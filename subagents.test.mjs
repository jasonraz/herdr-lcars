import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "subagents-"));
const run = (args, input, terminal = "t7") => execFileSync("python3", ["subagents.py", ...args],
  { input, env: { ...process.env, HERDR_APP_HOME: dir, HC_TERMINAL_ID: terminal } }).toString();
const send = (name, id, terminal) => run([], JSON.stringify({ hook_event_name: name, agent_id: id, agent_type: "Explore",
  transcript_path: join(dir, "s.jsonl") }), terminal);
const list = () => JSON.parse(run(["list"]));

test("a subagent is listed from start until it stops, finishes or its session ends", () => {
  mkdirSync(join(dir, "s", "subagents"), { recursive: true });
  send("SubagentStart", "a1");
  writeFileSync(join(dir, "s", "subagents", "agent-a1.meta.json"), JSON.stringify({ description: "Look around" }));
  assert.deepEqual(list().map((r) => [r.terminal, r.id, r.type, r.description]), [["t7", "a1", "Explore", "Look around"]]);
  send("SubagentStop", "a1");
  assert.deepEqual(list(), []);
  send("SubagentStart", "a2");
  writeFileSync(join(dir, "s", "subagents", "agent-a2.meta.json"), JSON.stringify({ finished: true }));
  assert.deepEqual(list(), []);
  send("SubagentStart", "a3");
  send("SessionEnd", "");
  assert.deepEqual(list(), []);
});

test("outside Herdr, or with a path for an id, nothing is written", () => {
  send("SubagentStart", "a4", "");
  send("SubagentStart", "../x");
  run([], "not json");
  assert.deepEqual(readdirSync(join(dir, "subagents")), []);
});

test("installing twice adds the hook once and keeps what was there", () => {
  const path = join(dir, "settings.json");
  writeFileSync(path, JSON.stringify({ model: "x", hooks: { SessionEnd: [{ hooks: [{ type: "command", command: "mine" }] }] } }));
  run(["install", path]);
  run(["install", path]);
  const s = JSON.parse(readFileSync(path));
  assert.equal(s.model, "x");
  assert.equal(s.hooks.SessionEnd.length, 2);
  assert.equal(s.hooks.SubagentStart.length, 1);
  writeFileSync(path, "{ broken");
  assert.throws(() => run(["install", path]));
  assert.equal(readFileSync(path, "utf8"), "{ broken");
});
