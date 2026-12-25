// A file name can hold newlines, which would end the message early and start another.
export const quoted = (path) => JSON.stringify(path).replace(/[\u007f-\u009f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

// What a one-hunk patch changes, without the file header.
export const hunkBody = (patch) => (patch ? patch.slice(patch.indexOf("\n@@ ")) : null);

// Pure: a patch of one hunk out of one file's `git diff`.
export function hunkPatch(diff, index) {
  const parts = diff.split(/(?<=\n)(?=@@ )/);
  const hunk = parts[index + 1];
  return hunk ? parts[0] + (hunk.endsWith("\n") ? hunk : `${hunk}\n`) : null;
}
