// Which of the programs the console leans on are there.

import { exec } from "herdr";

export async function missingTools() {
  const r = await exec("sh", ["-lc", 'for t in git gh claude codex; do command -v "$t" >/dev/null || echo "$t"; done; command -v gh >/dev/null && ! gh auth status >/dev/null 2>&1 && echo "gh login"; true'], { timeout: 30000 });
  return r.stdout.split("\n").filter(Boolean);
}
