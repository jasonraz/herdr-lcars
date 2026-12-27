import { test } from "node:test";
import assert from "node:assert/strict";
import { indent, sameEndings } from "./mods/lcars-files/text.js";

test("an edited file keeps its indentation and line endings", () => {
  assert.deepEqual(indent("a {\n\tb\n}"), { hard_tabs: true, tab_size: 4 });
  assert.deepEqual(indent("def a():\n    b\n"), { tab_size: 4 });
  assert.deepEqual(indent("a:\n  b\n"), { tab_size: 2 });
  assert.equal(sameEndings("a\r\nb\nc", "a\r\nb"), "a\r\nb\r\nc");
  assert.equal(sameEndings("a\nb", "a\n"), "a\nb");
});
