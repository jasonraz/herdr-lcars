// An agent's project is the repository its folder is in, not the space its tab happens to sit in.

import { exec, panes, shared, setShared } from "herdr";
import { projectName } from "./model.js";

const key = (p) => p.cwd;

export function withProject(rows) {
  const known = shared("lcars.projects") ?? {}, where = new Map(panes().map((p) => [p.terminal, p]));
  return rows.map((a) => {
    const p = where.get(a.address);
    return p?.cwd ? { ...a, space_name: known[key(p)] ?? projectName(p.cwd) } : a;
  });
}

// Asks git once per folder, so a subfolder or a worktree counts as its repository. `rev-parse` runs
// no filters or hooks. Another machine's folders keep their own name.
const asked = new Set();
export async function learnProjects() {
  for (const p of panes()) {
    if (!p.status || !p.cwd || p.terminal?.includes("/") || asked.has(p.cwd)) continue;
    asked.add(p.cwd);
    const r = await exec("git", ["-c", "safe.bareRepository=explicit", "rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: p.cwd }).catch(() => null);
    setShared("lcars.projects", { ...shared("lcars.projects"), [p.cwd]: projectName(p.cwd, r?.code === 0 ? r.stdout.trim() : null) });
  }
}
