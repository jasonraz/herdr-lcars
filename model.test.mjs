import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, realpathSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDENTIFY, PEEK, identify, isTrusted, repoId, trustKey } from "./mods/lcars/trust.js";
import { crew, counts, duration, gitStatus, branchList, sortCrew, moved, projectName } from "./mods/lcars/model.js";
import { stageState } from "./mods/lcars-changes/stage.js";

test("crew: urgent first, then longest waiting, unknown time last", () => {
  const list = [
    { id: "w", status: "working", since: 1 },
    { id: "b2", status: "blocked", since: null },
    { id: "b1", status: "blocked", since: 5 },
    { id: "d", status: "done", since: 1 },
  ];
  assert.deepEqual(crew(list).map((a) => a.id), ["b1", "b2", "d", "w"]);
  assert.deepEqual(counts(list), { blocked: 2, done: 1, working: 1, idle: 0 });
});

test("duration", () => {
  assert.equal(duration(null, 0), "");
  assert.equal(duration(0, 59_000), "<1M");
  assert.equal(duration(0, 3_600_000), "1H");
  assert.equal(duration(0, 90_000_000), "1D");
});

test("crew: helpers nest under parents and lift their family", () => {
  const agents = [
    { address: "a", status: "working", since: 1 },
    { address: "b", status: "idle", since: 1 },
    { address: "k", status: "working", since: 2 },
  ];
  const terminals = [
    { address: "a", state: "live" },
    { address: "b", state: "live" },
    { address: "k", state: "live", parent: "b" },
    { address: "e", state: "live", parent: "k", status: "error" },
    { address: "x", state: "exited", parent: "a", status: "error" },
  ];
  const rows = crew(agents, terminals);
  assert.deepEqual(rows.map((r) => [r.address, r.depth, r.status, Boolean(r.helper)]), [
    ["b", 0, "idle", false], ["k", 1, "working", false], ["e", 2, "blocked", true], ["a", 0, "working", false],
  ]);
});

test("gitStatus", () => {
  const out = "# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n1 .M N... a\n? b\n";
  assert.deepEqual(gitStatus(out), { branch: "main", upstream: "origin/main", ahead: 2, behind: 1, changes: 2 });
  assert.deepEqual(gitStatus("# branch.head (detached)\n"), { branch: "(detached)", upstream: null, ahead: 0, behind: 0, changes: 0 });
});

test("branchList", () => {
  assert.deepEqual(branchList("main\t*\t/r\nfeat/x\t \t\n"), [
    { name: "main", current: true, worktree: "/r" }, { name: "feat/x", current: false, worktree: null },
  ]);
});

test("stageState", () => {
  assert.deepEqual([" M", "??", "M ", "A ", "D ", "MM", "UU", "AA"].map(stageState),
    ["none", "none", "all", "all", "all", "part", "conflict", "conflict"]);
});

test("trust: both copies match, and only the listed repo passes", () => {
  for (const copy of ["lcars-changes", "lcars-files"]) assert.equal(readFileSync("mods/lcars/trust.js", "utf8"), readFileSync(`mods/${copy}/trust.js`, "utf8"));
  const list = [trustKey(null, "/r/.git")];
  assert.ok(isTrusted(list, null, "/r/.git"));
  assert.ok(!isTrusted(list, "vps", "/r/.git"));
  assert.ok(!isTrusted(undefined, null, "/r/.git"));
});

test("trust: a hostile repo runs nothing when only identified and peeked", () => {
  const dir = mkdtempSync(join(tmpdir(), "lcars-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString();
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "a"), "one\n");
  git("add", "a");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "one");
  git("branch", "base");
  git("branch", "-q", "--set-upstream-to=base");
  writeFileSync(join(dir, ".git/info/attributes"), "* filter=evil\n");
  git("config", "filter.evil.clean", "touch ran-filter; cat");
  git("config", "core.fsmonitor", "touch ran-monitor; false");
  writeFileSync(join(dir, "a"), "two\n");
  const ran = () => existsSync(join(dir, "ran-filter")) || existsSync(join(dir, "ran-monitor"));

  for (const args of [IDENTIFY, ...Object.values(PEEK)]) git(...args);
  assert.ok(!ran());
  // A partial clone missing its upstream commit: walking to it would run core.sshCommand.
  const base = git("rev-parse", "base").trim();
  git("-c", "core.fsmonitor=false", "-c", "filter.evil.clean=cat", "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--allow-empty", "-qm", "two");
  git("config", "core.repositoryformatversion", "1");
  git("config", "extensions.partialClone", "origin");
  git("config", "remote.origin.url", "ssh://example.invalid/x");
  git("config", "remote.origin.promisor", "true");
  git("config", "core.sshCommand", "touch ran-ssh; false");
  rmSync(join(dir, ".git/objects", base.slice(0, 2), base.slice(2)));
  delete process.env.GIT_SSH_COMMAND;
  for (const args of [IDENTIFY, ...Object.values(PEEK)]) git(...args);
  assert.ok(!ran() && !existsSync(join(dir, "ran-ssh")));
  assert.throws(() => git("rev-list", "--count", "HEAD...base")); // the control: walking does run it
  assert.ok(existsSync(join(dir, "ran-ssh")));

  git("status"); // the control: this repo really is hostile
  assert.ok(ran());
  rmSync(dir, { recursive: true, force: true });
});

test("trust: worktrees inherit, a folder borrowing a trusted config does not", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lcars-")));
  const git = (cwd, ...args) => execFileSync("git", args, { cwd: join(root, cwd), stdio: "pipe" }).toString();
  git(".", "init", "-q", "real");
  git("real", "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--allow-empty", "-qm", "one");
  git("real", "worktree", "add", "-q", "../linked");
  const common = join(root, "real/.git");
  assert.equal(repoId(git("real", ...IDENTIFY)), common);
  assert.equal(repoId(git("linked", ...IDENTIFY)), common);

  const fake = join(root, "fake/.git");
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(fake, "commondir"), common + "\n");
  assert.equal(git("fake", ...IDENTIFY).split("\n")[0], common); // the control: git does borrow it
  assert.equal(repoId(git("fake", ...IDENTIFY)), null);
  assert.ok(!isTrusted([trustKey(null, common)], null, null));
  rmSync(root, { recursive: true, force: true });
});

test("sorting keeps helpers with their lead, and dragging moves a family", () => {
  const rows = [{ address: "a", depth: 0, space_name: "z", since: 5 }, { address: "k", depth: 1 },
    { address: "b", depth: 0, space_name: "y", since: 1 }, { address: "c", depth: 0, space_name: "y", since: 9 }];
  const ids = (keys, extra) => sortCrew(rows, keys, extra).map((r) => r.address).join("");
  assert.equal(ids(["urgent"]), "akbc");
  assert.equal(ids(["project", "time"]), "bcak");
  assert.equal(ids(["context"], { context: { c: 9 } }), "cakb");
  assert.equal(ids(["mine"], { order: ["b", "a"] }), "bakc");
  assert.equal(ids(["recent"], { lastUsed: { c: 2, b: 1 } }), "cbak");
  assert.deepEqual(moved(["a", "b", "c"], "a", "c"), ["b", "c", "a"]);
  assert.deepEqual(moved(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
});

test("a project is its repository, from a subfolder or a worktree too", () => {
  assert.equal(projectName("/p/park/apps/api", "/p/park/.git"), "park");
  assert.equal(projectName("/w/park-fix-7", "/p/park/.git"), "park");
  assert.equal(projectName("/p/notes"), "notes");
  assert.equal(projectName("/w/x", "/srv/park.git"), "park.git");
});

test("trust is not lent to a folder the repository does not name", async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "bind-")));
  const sh = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "protocol.file.allow=always", ...args], { cwd, encoding: "utf8", stdio: "pipe" });
  const at = (cwd) => identify(async (args) => {
    try { return { code: 0, stdout: execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }) }; } catch { return { code: 1, stdout: "" }; }
  });
  for (const name of ["real", "lib", "evil", "evil2", "real/sub"]) mkdirSync(join(base, name), { recursive: true });
  for (const name of ["real", "lib"]) { sh(join(base, name), "init", "-q"); sh(join(base, name), "commit", "-q", "--allow-empty", "-m", "x"); }
  const real = join(base, "real"), git = join(real, ".git");
  sh(real, "worktree", "add", "-q", join(base, "linked"));
  sh(real, "submodule", "add", "-q", join(base, "lib"), "mod");
  writeFileSync(join(base, "evil/.git"), `gitdir: ${git}\n`);
  writeFileSync(join(base, "evil2/.git"), `gitdir: ${git}/worktrees/linked\n`);
  assert.equal(await at(real), git);
  assert.equal(await at(join(real, "sub")), git);
  assert.equal(await at(join(base, "linked")), git);
  assert.equal(await at(join(real, "mod")), join(git, "modules/mod"));
  assert.equal(await at(join(base, "evil")), null);
  assert.equal(await at(join(base, "evil2")), null);
  // a space belongs to the folder's name: trimming it would read as the trusted sibling
  mkdirSync(join(base, "real "));
  writeFileSync(join(base, "real /.git"), `gitdir: ${git}\n`);
  assert.equal(await at(join(base, "real ")), null);
  mkdirSync(join(base, "real\r"));
  writeFileSync(join(base, "real\r/.git"), `gitdir: ${git}\n`);
  assert.equal(await at(join(base, "real\r")), null);
  rmSync(base, { recursive: true, force: true });
});
