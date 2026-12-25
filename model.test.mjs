import { test } from "node:test";
import assert from "node:assert/strict";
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
