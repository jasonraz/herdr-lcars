// Pure: setup file lists, diff line numbers and Codex's logs.

// Only plain files inside the repository: no absolute paths, no climbing out, nothing of git's.
export const safePaths = (text) => (text ?? "").split(/\s+/).filter((p) =>
  p && !p.startsWith("/") && !p.startsWith("-") && !p.split("/").some((s) => s === ".." || s === ".git"));

// Each line of a unified diff with the file and line number a review comment would name.
export function diffLines(diff) {
  let path = null, before = 0, after = 0, left = 0, right = 0;
  return diff.split("\n").map((text) => {
    if (left > 0 || right > 0) {
      if (text[0] === "+") { right--; return { text, path, line: after++, side: "RIGHT" }; }
      if (text[0] === "-") { left--; return { text, path, line: before++, side: "LEFT" }; }
      if (text[0] !== "\\") { left--; right--; before++; return { text, path, line: after++, side: "RIGHT" }; }
      return { text };
    }
    if (text.startsWith("diff --git ")) path = null;
    else if (text.startsWith("+++ b/")) path = text.slice(6).replace(/\t$/, "");
    else if (text.startsWith("--- a/")) path ??= text.slice(6).replace(/\t$/, ""); // a deleted file has no new name
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
    if (hunk) { before = +hunk[1]; left = +(hunk[2] ?? 1); after = +hunk[3]; right = +(hunk[4] ?? 1); }
    return { text };
  });
}

// Context now and tokens used so far, from a Codex session log.
export function codexStats(text) {
  for (const line of text.split("\n").reverse()) {
    try {
      const p = JSON.parse(line).payload;
      if (p?.type === "token_count" && p.info) {
        return { context: p.info.last_token_usage?.input_tokens ?? null, used: p.info.total_token_usage?.total_tokens ?? null };
      }
    } catch { /* a cut-off line */ }
  }
  return null;
}

// sh -c COPY sh <main> <worktree> <file>: a regular file, never through a link on either side, never over anything.
export const COPY = `set -f
[ -f "$1/$3" ] && [ ! -L "$1/$3" ] || exit 0
if [ -e "$2/$3" ] || [ -L "$2/$3" ]; then exit 0; fi
from=$1; to=$2; IFS=/
for part in $(dirname "$3"); do
  [ "$part" = . ] && continue
  from="$from/$part"; to="$to/$part"
  if [ -L "$from" ] || [ -L "$to" ]; then exit 1; fi
  [ -d "$to" ] || mkdir "$to" || exit 1
done
cp "$1/$3" "$2/$3"`;
