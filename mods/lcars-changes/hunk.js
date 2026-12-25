// What a one-hunk patch changes, without the file header.
export const hunkBody = (patch) => (patch ? patch.slice(patch.indexOf("\n@@ ")) : null);

// Pure: a patch of one hunk out of one file's `git diff`.
export function hunkPatch(diff, index) {
  const parts = diff.split(/^(?=@@ )/m);
  const hunk = parts[index + 1];
  return hunk ? parts[0] + (hunk.endsWith("\n") ? hunk : `${hunk}\n`) : null;
}
