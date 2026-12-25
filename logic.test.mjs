import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { slug, issueBranch, worktrees, board, record, segments, tail, sharedCheckout, summary, matches, inCheckout, toIssues, issuePrompt, feedbackPrompt } from "./mods/lcars/logic.js";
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
