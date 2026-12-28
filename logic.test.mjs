import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { slug, issueBranch, worktrees, board, record, segments, tail, sharedCheckout, summary, matches, inCheckout, toIssues, toStates, issuePrompt, feedbackPrompt, ticket } from "./mods/lcars/logic.js";
import { hunkPatch, quoted } from "./mods/lcars-changes/hunk.js";

test("slug keeps only what a branch name can safely hold", () => {
  assert.equal(slug("Fix: the `login` bug!! --force"), "fix-the-login-bug-force");
  assert.equal(slug("../.."), "work");
  assert.equal(issueBranch({ number: 7, title: "A b" }), "issue/7/a-b");
});

test("board places each issue", () => {
  const issues = [1, 2, 3, 4].map((number) => ({ number, title: `t${number}` }));
  const trees = worktrees("worktree /r\nbranch refs/heads/main\n\nworktree /w2\nbranch refs/heads/issue/2/x\n\nworktree /w3\nbranch refs/heads/issue/3/x\n");
  const prs = [
    { number: 9, headRefName: "issue/4/x", state: "OPEN" },
    { number: 8, headRefName: "issue/5/x", state: "MERGED", title: "old" },
    { number: 6, headRefName: "issue/6/x", state: "CLOSED" },
  ];
  const panes = [{ cwd: "/w2/src", status: "blocked", terminal: "t2" }, { cwd: "/w30", status: "working", terminal: "t9" }];
  assert.deepEqual(board(issues, prs, trees, panes).map((c) => [c.number, c.column, c.terminal]), [
    [1, "TO DO", null], [2, "NEEDS YOU", "t2"], [3, "READY", null], [4, "IN REVIEW", null], [5, "MERGED", null],
  ]);
});

test("record logs changes once, and segments cover the range", () => {
  const a = { address: "t1", label: "a", since: 10, status: "working" };
  let r = record(null, [a], 100);
  assert.equal(r.history.events[0].at, 10);
  assert.equal(record(r.history, [a], 200).changed, false);
  r = record(r.history, [{ ...a, status: "blocked" }], 60);
  r = record(r.history, [{ address: "t2", label: "b", status: "idle" }], 80);
  assert.deepEqual(r.history.events.map((e) => e.status), ["working", "blocked", "idle", "gone"]);
  assert.deepEqual(segments(r.history.events, "t1", 10, 110).map((s) => [s.status, s.left, s.width]),
    [["working", 0, 0.5], ["blocked", 0.5, 0.2]]);
});

test("tail drops blank and rule lines", () => {
  assert.deepEqual(tail("a\n\n────\nb  \n c\n", 2), ["b", " c"]);
});

test("sharedCheckout flags only active agents in the same folder", () => {
  const rows = [{ address: "t1", status: "working" }, { address: "t2", status: "blocked" }, { address: "t3", status: "idle" }, { address: "v/t4", status: "working" }];
  const panes = ["t1", "t2", "t3", "v/t4"].map((terminal) => ({ terminal, cwd: "/r" }));
  assert.deepEqual([...sharedCheckout(rows, panes)], ["t1", "t2"]);
});

test("summary and matches", () => {
  const events = [{ at: 0, address: "t1", name: "a|b", status: "working" }, { at: 60000, address: "t1", name: "a|b", status: "blocked" }];
  assert.match(summary(events, 0, 180000), /\| a\/b \| 1 \| 2 \|/);
  assert.equal(matches([{ text: "Fix Login" }, { text: "logout" }], "log fix").length, 1);
});

test("hunkPatch applies one hunk and leaves the other unstaged", () => {
  const dir = mkdtempSync(join(tmpdir(), "lcars-"));
  const git = (args, input) => execFileSync("git", args, { cwd: dir, input, stdio: "pipe" }).toString();
  git(["init", "-q"]);
  const lines = Array.from({ length: 30 }, (_, i) => `l${i}`);
  writeFileSync(join(dir, "f"), lines.join("\n"));
  git(["add", "f"]);
  lines[1] = "first"; lines[28] = "second";
  writeFileSync(join(dir, "f"), lines.join("\n"));
  git(["apply", "--cached", "-"], hunkPatch(git(["diff", "--", "f"]), 1));
  assert.match(git(["diff", "--cached"]), /\+second/);
  assert.doesNotMatch(git(["diff", "--cached"]), /\+first/);
  assert.equal(hunkPatch("header\n", 0), null);
  rmSync(dir, { recursive: true, force: true });
});

test("inCheckout: the whole tree, one machine", () => {
  const panes = [{ terminal: "t1", cwd: "/r" }, { terminal: "t2", cwd: "/r/a/b" }, { terminal: "t3", cwd: "/r2" }, { terminal: "vps/t4", cwd: "/r" }, { terminal: null, cwd: "/r" }];
  assert.deepEqual(inCheckout(panes, "/r", null).map((p) => p.terminal), ["t1", "t2"]);
  assert.deepEqual(inCheckout(panes, "/r", "vps").map((p) => p.terminal), ["vps/t4"]);
  assert.deepEqual(inCheckout(panes, undefined, null), []);
});

test("hunks split on real newlines only", () => {
  const diff = "head\n@@ -1 +1 @@\n+a\r@@ fake\u2028@@ fake\n@@ -9 +9 @@\n+b\n";
  assert.equal(hunkPatch(diff, 1), "head\n@@ -9 +9 @@\n+b\n");
});

test("a file name cannot break out of its quotes", () => {
  assert.doesNotMatch(quoted("a\nrm -rf\u2028\u009b"), /[\n\u2028\u009b]/);
});

test("outside authors are marked and comments are not asked for", () => {
  const list = [{ number: 1, title: "a", user: { login: "me" }, author_association: "OWNER" },
    { number: 2, title: "b", user: { login: "x" }, author_association: "NONE" }, { number: 3, pull_request: {} }];
  assert.deepEqual(toIssues(list).map((i) => [i.number, i.outside]), [[1, false], [2, true]]);
  assert.doesNotMatch(issuePrompt(2), /--comments/);
});

test("outsiders' text is frozen or filtered", () => {
  const [mine, theirs] = toIssues([{ number: 1, title: "a", author_association: "OWNER" }, { number: 2, title: "b", body: "c", author_association: "NONE" }]);
  assert.deepEqual([mine.seal, theirs.seal], [null, "b\n\nc"]);
  assert.match(issuePrompt(2, "/g/f.md"), /approved copy.*\/g\/f\.md/);
  assert.doesNotMatch(issuePrompt(2, "/g/f.md"), /gh issue view/);
  assert.match(feedbackPrompt(3), /select\(\.authorAssociation=="OWNER"/);
  assert.doesNotMatch(feedbackPrompt(3), /--comments/);
});

test("hidden characters in an outsider's issue are spelled out", () => {
  const [i] = toIssues([{ number: 1, title: "t\u200b", body: "a\r\nb\u{e0041}<!-- c -->", author_association: "NONE" }]);
  assert.equal(i.seal, "t<U+200B>\n\na\nb<U+E0041><!-- c -->");
});

test("a project's State places the card, and agents are found on the branches people name", () => {
  const issues = [1, 2, 3, 4, 2026].map((number) => ({ number, title: `t${number}` }));
  const trees = worktrees("worktree /w1\nbranch refs/heads/feature/1-x\n\nworktree /w4\nbranch refs/heads/fix/4\n\nworktree /r\nbranch refs/heads/release/2026x\n");
  const panes = [{ cwd: "/w1", status: "blocked", terminal: "t1" }];
  const states = { 1: "In Development", 2: "Backlog", 3: "Deployed to Dev" };
  const prs = [{ number: 8, headRefName: "issue/9/x", state: "MERGED" }];
  assert.deepEqual(board(issues, prs, trees, panes, null, states).map((c) => [c.number, c.column, c.tree, c.waiting]), [
    [1, "WORKING", true, true], [2, "BACKLOG", false, false], [3, "DEPLOY", false, false],
    // unknown to the project: guessed, into the same columns; the closed #9 is left out
    [4, "WORKING", true, false], [2026, "TO DO", false, false],
  ]);
});

test("states come from the first open project that has one", () => {
  const item = (closed, name) => ({ project: { closed }, state: name ? { name } : null });
  const page = (...nodes) => ({ data: { repository: { issues: { nodes } } } });
  assert.deepEqual(toStates([
    page({ number: 1, projectItems: { nodes: [item(true, "Old"), item(false, null), item(false, "Blocked")] } }),
    page({ number: 2, projectItems: { nodes: [] } }),
  ]), { 1: "Blocked" });
});

test("a ticket shows who has it and every comment, and fetches no images", () => {
  assert.deepEqual(toIssues([{ number: 1, title: "a", assignees: [{ login: "jo" }] }])[0].assignees, ["jo"]);
  const md = ticket({ state: "OPEN", author: { login: "a" }, assignees: [], labels: [{ name: "bug" }],
    body: "see ![shot](https://x/y.png)\r\nand ![r][1]", comments: [{ author: { login: "b" }, createdAt: "2026-01-02T03:04:05Z", body: "hi" }] });
  assert.match(md, /assigned to \*\*nobody\*\* · opened by a · bug/);
  assert.ok(md.includes("see [shot](https://x/y.png)\nand [r][1]") && !md.includes("!["));
  assert.match(md, /\*\*b\*\* commented 2026-01-02\n\nhi/);
  // stripping one mark must not leave another image behind
  assert.ok(!ticket({ body: "!![x](https://x/y.png) !!![z][1]", comments: [{ body: "!![c](u)" }] }).includes("!["));
});
