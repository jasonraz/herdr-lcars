// Which repositories may have git compare their files: that runs filters and hooks named in
// the repo's own config. This file is copied in mods/lcars and mods/lcars-changes (a test
// keeps them the same).

// Where the config really lives. A hostile core.worktree can fake the top folder, not this.
export const IDENTIFY = ["-c", "safe.bareRepository=explicit", "rev-parse", "--path-format=absolute", "--git-common-dir"];

// All an untrusted repository is asked: refs only, nothing that reads the working files.
export const PEEK = {
  branch: ["symbolic-ref", "--short", "-q", "HEAD"],
  upstream: ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
  counts: ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
};

export const trustKey = (on, dir) => JSON.stringify([on ?? null, dir]);
export const isTrusted = (list, on, dir) => Array.isArray(list) && list.includes(trustKey(on, dir));
