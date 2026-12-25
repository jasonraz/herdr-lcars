// A made-up crew, to see the panels without one.

const row = (address, name, status, depth, space, minutes, more = {}) =>
  ({ address, pane_name: name, status, depth, space_name: space, since: Date.now() - minutes * 60000, program: { name: depth ? "Explore" : "Claude Code" }, helper: depth > 0, ...more });

export const demoCrew = () => [
  row("demo-1", "Shield frequencies", "blocked", 0, "defense", 3),
  row("demo-2", "Warp core tuning", "working", 0, "engineering", 14, { focused: true }),
  row("demo-3", "Plasma survey", "working", 1, "engineering", 2),
  row("demo-4", "Coil test", "idle", 1, "engineering", 1),
  row("demo-5", "Star charts", "done", 0, "astrometrics", 8),
  row("demo-6", "Holodeck safety", "idle", 0, "recreation", 190),
];
