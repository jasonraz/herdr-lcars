// Which repositories may have git compare their files: that runs filters and hooks named in
// the repo's own config. This file is copied in mods/lcars, mods/lcars-changes and mods/lcars-files (a test
// keeps them the same).

// Where the config really lives. A hostile core.worktree can fake the top folder, not this.
export const IDENTIFY = ["-c", "safe.bareRepository=explicit", "rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"];

// The identity trust is kept under, from IDENTIFY's output. A git folder may borrow another's
// config (`commondir`) while bringing its own config.worktree, so only the repository itself or
// its registered worktrees count; anything else is null and never trusted.
export function repoId(stdout) {
  const [common, dir] = stdout.replace(/\r?\n$/, "").split(/\r?\n/);
  if (!common || !dir) return null;
  const linked = dir.startsWith(`${common}/worktrees/`) && !dir.slice(common.length + 11).includes("/");
  return dir === common || linked ? common : null;
}

// Only git's line ending comes off its output: a space at the end belongs to the folder's name, and
// trimming it would check, or run in, a sibling folder.

// `path` as git wrote it in a config, from the folder it is relative to.
const from = (base, path) => {
  const out = path.startsWith("/") ? [""] : base.split("/");
  for (const part of path.split("/")) if (part === "..") out.pop(); else if (part && part !== ".") out.push(part);
  return out.join("/");
};

// The repository `git` (args => exec result, run in one folder) may be trusted as, or null. A `.git`
// file can name any repository, so that repository has to name the folder back: otherwise a folder
// nobody trusted borrows the trust, and the check command runs its scripts.
// shortcut: a repository made with --separate-git-dir names no folder and is refused; allow it if wanted.
export async function identify(git) {
  const id = await git(IDENTIFY);
  const dir = id.code === 0 ? repoId(id.stdout) : null;
  if (!dir) return null;
  const top = await git(["rev-parse", "--show-toplevel"]);
  if (top.code !== 0) return null;
  const root = top.stdout.replace(/\r?\n$/, "");
  const list = await git([`--git-dir=${dir}`, "worktree", "list", "--porcelain"]);
  if (list.code === 0 && list.stdout.split("\n").includes(`worktree ${root}`)) return dir;
  // a submodule's folder is named only by its own core.worktree
  const own = await git([`--git-dir=${dir}`, "config", "--get", "core.worktree"]);
  return own.code === 0 && from(dir, own.stdout.replace(/\r?\n$/, "")) === root ? dir : null;
}

// All an untrusted repository is asked: ref names only. Nothing that reads the working files,
// or walks commits (a missing one in a partial clone is fetched with the repo's own ssh command).
export const PEEK = {
  branch: ["symbolic-ref", "--short", "-q", "HEAD"],
  upstream: ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
};

export const trustKey = (on, dir) => JSON.stringify([on ?? null, dir]);
export const isTrusted = (list, on, dir) => Boolean(dir) && Array.isArray(list) && list.includes(trustKey(on, dir));
