import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { safePaths, diffLines, codexStats, COPY } from "./mods/lcars/extras.js";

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

test("setup copies never follow a link or overwrite", () => {
  const dir = mkdtempSync(join(tmpdir(), "c-")), main = join(dir, "main"), tree = join(dir, "tree"), outside = join(dir, "outside");
  for (const d of [join(main, "a"), join(main, "l"), tree, outside]) mkdirSync(d, { recursive: true });
  for (const f of ["a/env", "l/env", "top", "dangling"]) writeFileSync(join(main, f), "secret");
  symlinkSync(outside, join(tree, "l"));
  symlinkSync(join(outside, "made"), join(tree, "dangling"));
  writeFileSync(join(tree, "top"), "kept");
  const copy = (f) => { try { execFileSync("sh", ["-c", COPY, "sh", main, tree, f]); return 0; } catch (e) { return e.status; } };
  assert.equal(copy("a/env"), 0);
  assert.equal(copy("l/env"), 1);
  assert.equal(copy("dangling"), 0);
  assert.equal(copy("top"), 0);
  assert.equal(readFileSync(join(tree, "a/env"), "utf8"), "secret");
  assert.equal(readFileSync(join(tree, "top"), "utf8"), "kept");
  assert.equal(existsSync(join(outside, "env")), false);
  assert.equal(existsSync(join(outside, "made")), false);
});
