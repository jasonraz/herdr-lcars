// Git and gh for the views. Anything that compares files asks for a trusted repository first.

import { exec, shared } from "herdr";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";
import { safePaths, COPY } from "./extras.js";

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

// What you said a new worktree of this repository needs, before an agent goes to work in it.
// If any of that fails, the worktree and branch made here are taken away again, so it can be retried.
export async function addWorktree(dir, path, branch, base) {
  // checked here, at the moment git would run the repository's hooks
  if (!isTrusted(shared("lcars.trusted"), null, dir)) throw new Error("Repository is no longer trusted.");
  const main = dir.replace(/\/\.git$/, "");
  await call("git", ["worktree", "add", "--no-track", "-b", branch, path, base], main);
  try {
    const setup = shared("lcars.setup")?.[dir];
    for (const file of safePaths(setup?.files)) await call("sh", ["-c", COPY, "sh", main, path, file]);
    if (setup?.command) await call("sh", ["-lc", setup.command], path, null, 600000);
  } catch (e) {
    await call("git", ["worktree", "remove", "--force", path], main).then(() => call("git", ["branch", "-D", branch], main)).catch(() => {});
    throw new Error(`Setup failed: ${String(e).slice(0, 200)}`);
  }
}
