// Git and gh for the views. Anything that compares files asks for a trusted repository first.

import { exec, shared } from "herdr";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";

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
