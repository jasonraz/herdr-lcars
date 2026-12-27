// Claude Code's built-in subagents have no terminal. The hook (subagents.py) notes them down; this reads the notes.

import { exec, home, shared, setShared, watchFolder } from "herdr";

export const asHelpers = (rows) => rows.map((r) => ({
  address: `${r.terminal}#${r.id}`, parent: r.terminal, state: "live", status: "working", since: r.at,
  pane_name: r.description || r.type, program: { name: r.type }, subagent: true,
}));

// Terminals plus the subagents, so `crew` nests them under the agent that launched them.
export const withSubagents = (terminals) => [...terminals, ...asHelpers(shared("lcars.subagents") ?? [])];

export async function readSubagents() {
  const at = `${home()}/.config/herdr-app`;
  const r = await exec("python3", [`${at}/hooks/subagents.py`, "list"]);
  if (r.code !== 0) return;
  const rows = JSON.parse(r.stdout);
  if (JSON.stringify(rows) !== JSON.stringify(shared("lcars.subagents") ?? [])) setShared("lcars.subagents", rows);
}

// Read when the hook writes or removes a note.
export async function watchSubagents() {
  for (;;) {
    await readSubagents();
    await watchFolder(`${home()}/.config/herdr-app/subagents`);
  }
}
