// Which repositories may have git compare their files: that runs filters and hooks named in
// the repo's own config. This file is copied in mods/lcars, mods/lcars-changes and mods/lcars-files (a test
// keeps them the same).

// Where the config really lives. A hostile core.worktree can fake the top folder, not this.
export const IDENTIFY = ["-c", "safe.bareRepository=explicit", "rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"];

// The identity trust is kept under, from IDENTIFY's output. A git folder may borrow another's
// config (`commondir`) while bringing its own config.worktree, so only the repository itself or
// its registered worktrees count; anything else is null and never trusted.
export function repoId(stdout) {
  const [common, dir] = stdout.trim().split("\n");
  if (!common || !dir) return null;
  const linked = dir.startsWith(`${common}/worktrees/`) && !dir.slice(common.length + 11).includes("/");
  return dir === common || linked ? common : null;
}

// All an untrusted repository is asked: ref names only. Nothing that reads the working files,
// or walks commits (a missing one in a partial clone is fetched with the repo's own ssh command).
export const PEEK = {
  branch: ["symbolic-ref", "--short", "-q", "HEAD"],
  upstream: ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
};

export const trustKey = (on, dir) => JSON.stringify([on ?? null, dir]);
export const isTrusted = (list, on, dir) => Boolean(dir) && Array.isArray(list) && list.includes(trustKey(on, dir));
