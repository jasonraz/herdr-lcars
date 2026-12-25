import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { safePaths, diffLines, codexStats } from "./mods/lcars/extras.js";

test("setup files stay inside the repository", () => {
  assert.deepEqual(safePaths(".env a/b.json /etc/x ../y a/../../z .git/config -rf"), [".env", "a/b.json"]);
});

test("diff lines carry the numbers a review comment needs", () => {
  const diff = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -2,2 +2,2 @@\n same\n---- old\n++++ new\ndiff --git a/g b/g\ndeleted file mode 100644\n--- a/g\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone";
  const got = diffLines(diff).filter((l) => l.line).map((l) => [l.path, l.line, l.side, l.text]);
  assert.deepEqual(got, [["f", 2, "RIGHT", " same"], ["f", 3, "LEFT", "---- old"], ["f", 3, "RIGHT", "++++ new"], ["g", 1, "LEFT", "-gone"]]);
});

test("codex log gives context and total", () => {
  const line = JSON.stringify({ payload: { type: "token_count", info: { last_token_usage: { input_tokens: 5 }, total_token_usage: { total_tokens: 9 } } } });
  assert.deepEqual(codexStats(`${line}\n{"cut`), { context: 5, used: 9 });
});

test("shortcuts never replace a key", () => {
  const file = join(mkdtempSync(join(tmpdir(), "k-")), "keys.json");
  writeFileSync(file, JSON.stringify({ global: { "ctrl-alt-f": "mine" }, terminal: { "ctrl-alt-s": "theirs" } }));
  execFileSync("python3", ["keys.py", file]);
  const keys = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(keys.global["ctrl-alt-f"], "mine");
  assert.equal(keys.global["ctrl-alt-s"], undefined);
  assert.equal(keys.global["ctrl-alt-w"], "lcars.wall");
});
