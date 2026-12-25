// Git and gh for the views. Anything that compares files asks for a trusted repository first.

import { exec, shared } from "herdr";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";
import { safePaths } from "./extras.js";

// Resolves with stdout; rejects with what the program said.
export async function call(cmd, args, cwd, on, timeout = 120000) {
  const r = await exec(cmd, args, { cwd, on, timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `${cmd} exited ${r.code}`);
  return r.stdout;
}

export async function trusted(cwd, on) {
  const id = await exec("git", IDENTIFY, { cwd, on });
  const dir = id.code === 0 ? repoId(id.stdout) : null;
  if (!isTrusted(shared("lcars.trusted"), on, dir)) throw new Error("Trust this repository first, in the Git panel.");
  const root = (await call("git", ["rev-parse", "--show-toplevel"], cwd, on)).trim();
  return { dir, root, name: dir.replace(/\/\.git$/, "").split("/").pop() };
}

// Copies only regular files, and never through a link that leads out of the new worktree.
const COPY = '[ -f "$1/$3" ] && [ ! -L "$1/$3" ] || exit 0\nd=$(dirname "$2/$3"); mkdir -p "$d" || exit 1\n' +
  'case "$(cd "$d" && pwd -P)/" in "$(cd "$2" && pwd -P)"/*) cp -n "$1/$3" "$2/$3";; *) exit 1;; esac';

// What you said a new worktree of this repository needs, before an agent goes to work in it.
export async function addWorktree(dir, path, args) {
  const main = dir.replace(/\/\.git$/, "");
  await call("git", ["worktree", "add", ...args], main);
  const setup = shared("lcars.setup")?.[dir];
  for (const file of safePaths(setup?.files)) await call("sh", ["-c", COPY, "sh", main, path, file]);
  if (setup?.command) await call("sh", ["-lc", setup.command], path, null, 600000);
}
