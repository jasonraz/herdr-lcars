import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConflicts, resolveConflicts, hasMarkers } from "./mods/lcars/conflicts.js";
import { step, running, parseFindings, worktreePath, ROUNDS } from "./mods/lcars/pilot.js";
import { collisions, changedFiles, claudeFolder, contextTokens, families, ownFiles, commitFiles } from "./mods/lcars/sense.js";

test("conflicts round-trip, keeping CRLF and dropping the base", () => {
  const text = "a\r\n<<<<<<< HEAD\r\nours\r\n||||||| x\r\nbase\r\n=======\r\ntheirs\r\n>>>>>>> b\r\nz";
  const parts = parseConflicts(text);
  assert.equal(resolveConflicts(parts, ["ours"]), "a\r\nours\r\nz");
  assert.equal(resolveConflicts(parts, ["both"]), "a\r\nours\r\ntheirs\r\nz");
  assert.equal(resolveConflicts(parts, []), null);
  assert.equal(parseConflicts("<<<<<<< a\nx\n"), null);
  assert.equal(parseConflicts("Title\n=======\n").length, 1);
});

const run = (job, facts, max = 2) => step(job, facts, [job], max);

test("an issue carries itself, and stops after the round limit", () => {
  let job = { stage: "queued", auto: true };
  assert.equal(run(job, {}).action, "start");
  assert.equal(step(job, {}, [{ stage: "working" }, { stage: "reviewing" }, job], 2), null);
  job = { ...job, stage: "working" };
  assert.equal(run(job, { agent: { status: "idle" } }), null, "idle before ever working is not finished");
  job = run(job, { agent: { status: "working" } }).job;
  let r = run(job, { agent: { status: "done" }, checks: true });
  assert.equal(r.action, "check");
  r = run(r.job, { result: { ok: false } });
  assert.deepEqual([r.action, r.job.round], ["fix", 1]);
  assert.equal(run({ ...r.job, stage: "checking", round: ROUNDS }, { result: { ok: false } }).job.stage, "stuck");
  r = run({ ...job, stage: "checking" }, { result: { ok: true } });
  assert.equal(r.action, "review");
  assert.equal(run(r.job, { findings: ["x"] }).job.stage, "findings");
  assert.equal(run(r.job, { findings: [] }).job.stage, "ready");
  assert.equal(run({ stage: "working", seen: true, auto: false }, { agent: { status: "idle" } }).job.stage, "ready");
  assert.equal(running([{ stage: "queued" }, { stage: "fixing" }, { stage: "ready" }]), 1);
});

test("findings, paths, collisions, context", () => {
  assert.equal(parseFindings("{"), null);
  assert.deepEqual(parseFindings('["a",{"b":1}]'), ["a", '{"b":1}']);
  assert.equal(worktreePath("/h", "r", "issue/1/x"), "/h/.herdr/worktrees/r/issue-1-x");
  assert.deepEqual(changedFiles(" M a b\0?? c\0"), ["a b", "c"]);
  assert.deepEqual(collisions([{ repo: "r", files: ["f", "g"], agents: ["1"] }, { repo: "r", files: ["f"], agents: ["2"] },
    { repo: "other", files: ["g"], agents: ["3"] }]), { 1: ["f"], 2: ["f"] });
  assert.equal(claudeFolder("/h", "/Users/a.b/x_y"), "/h/.claude/projects/-Users-a-b-x-y");
  assert.equal(contextTokens('{"message":{"usage":{"input_tokens":1,"cache_read_input_tokens":9}}}\n{"cut'), 10);
});

test("map groups leads by space and keeps helpers under them", () => {
  const rows = [{ address: "a", depth: 0, space_name: "x" }, { address: "k", depth: 1 }, { address: "g", depth: 2 },
    { address: "b", depth: 0, space_name: "y" }, { address: "c", depth: 0, space_name: "x" }];
  const out = families(rows).map(([space, members]) => [space, members.map(([lead, helpers]) => [lead.address, helpers.length])]);
  assert.deepEqual(out, [["x", [["a", 2], ["c", 0]]], ["y", [["b", 0]]]]);
});

test("ambiguous markers are refused", () => {
  assert.equal(parseConflicts("<<<<<<< a\nTitle\n=======\n=======\nx\n>>>>>>> b\n"), null);
  assert.equal(parseConflicts("<<<<<<< a\nx\n=======\n||||||| y\n>>>>>>> b\n"), null);
});

test("quick finishers move on, and one review is enough without checks", () => {
  assert.equal(run({ stage: "starting" }, { agent: { status: "done" } }).job.seen, true);
  assert.equal(run({ stage: "working", seen: true, auto: true, reviewed: true }, { agent: { status: "idle" } }).job.stage, "ready");
});

test("forged markers in a side are spotted", () => {
  assert.equal(hasMarkers("a\n>>>>>>> fake\nb"), true);
  assert.equal(hasMarkers("=======\r\n"), true);
  assert.equal(hasMarkers("========\n// <<<<<<< not at the start"), false);
});

test("shared commits are nobody's edit, and START skips the queue", () => {
  const trees = ownFiles([{ repo: "r", loose: ["x"], commits: commitFiles("\x01aaa\n\nshared\n\x01bbb\n\nmine\n") },
    { repo: "r", loose: [], commits: { aaa: ["shared"] } }]);
  assert.deepEqual(trees.map((t) => t.files), [["x", "mine"], []]);
  const job = { stage: "queued", now: true };
  assert.equal(step(job, {}, [{ stage: "working" }, { stage: "working" }, job], 2).action, "start");
});
