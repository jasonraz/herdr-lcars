import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDENTIFY, PEEK, isTrusted, trustKey } from "./mods/lcars/trust.js";
import { crew, counts, duration, gitStatus, branchList } from "./mods/lcars/model.js";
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
  assert.equal(readFileSync("mods/lcars/trust.js", "utf8"), readFileSync("mods/lcars-changes/trust.js", "utf8"));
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
  git("status"); // the control: this repo really is hostile
  assert.ok(ran());
  rmSync(dir, { recursive: true, force: true });
});
