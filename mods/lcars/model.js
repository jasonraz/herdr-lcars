// Pure: crew order and nesting, counts, durations and git status.

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const rank = (status) => RANK[status] ?? 0;

// Rows in display order: each top agent followed by its live sub-terminals, depth first.
// A family sorts by its most urgent member, then by who has been in that state longest.
export function crew(agents, terminals = []) {
  const listed = new Map(agents.map((a) => [a.address, a]));
  const live = new Map(terminals.filter((t) => t.state === "live").map((t) => [t.address, t]));
  const kids = new Map();
  for (const t of live.values()) if (t.parent) kids.set(t.parent, [...(kids.get(t.parent) ?? []), t]);

  const hasAgentAbove = (address) => {
    const seen = new Set([address]);
    for (let p = live.get(address)?.parent; p && live.has(p) && !seen.has(p); p = live.get(p).parent) {
      if (listed.has(p)) return true;
      seen.add(p);
    }
    return false;
  };

  // A helper without a pane reports to its parent: an error needs you, "done" is not news.
  const helper = (t) => listed.get(t.address) ?? {
    ...t, helper: true, since: t.since ?? null,
    status: t.status === "error" ? "blocked" : t.status === "done" ? "idle" : t.status,
  };

  const family = (lead) => {
    const rows = [], seen = new Set();
    const walk = (row, depth) => {
      if (seen.has(row.address)) return;
      seen.add(row.address);
      rows.push({ ...row, depth });
      for (const t of kids.get(row.address) ?? []) walk(helper(t), depth + 1);
    };
    walk(lead, 0);
    const top = Math.max(...rows.map((r) => rank(r.status)));
    const since = Math.min(...rows.filter((r) => rank(r.status) === top).map((r) => r.since ?? Infinity));
    return { rows, top, since };
  };

  return agents.filter((a) => !hasAgentAbove(a.address)).map(family)
    .sort((a, b) => b.top - a.top || a.since - b.since)
    .flatMap((f) => f.rows);
}

export function counts(rows) {
  const n = { blocked: 0, done: 0, working: 0, idle: 0 };
  for (const a of rows) if (a.status in n) n[a.status]++;
  return n;
}

export function duration(since, now) {
  if (since == null) return "";
  const m = Math.floor((now - since) / 60000);
  if (m < 1) return "<1M";
  if (m < 60) return `${m}M`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}H` : `${Math.floor(h / 24)}D`;
}

// From for-each-ref with tab-separated name, HEAD mark and worktree path.
export function branchList(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const [name, head, worktree] = line.split("\t");
    return { name, current: head === "*", worktree: worktree || null };
  });
}

// From `git status --porcelain=v2 --branch`.
export function gitStatus(text) {
  const lines = text.split("\n").filter(Boolean);
  const header = (name) => lines.find((l) => l.startsWith(`# branch.${name} `))?.slice(name.length + 10);
  const ab = /^\+(\d+) -(\d+)$/.exec(header("ab") ?? "");
  return {
    branch: header("head") ?? "?",
    upstream: header("upstream") ?? null,
    ahead: ab ? +ab[1] : 0,
    behind: ab ? +ab[2] : 0,
    changes: lines.filter((l) => !l.startsWith("#")).length,
  };
}

// `keys` in priority order; "mine" is the order you dragged. Helpers travel with their lead,
// and ties keep the order `crew` gave (most urgent first).
export function sortCrew(rows, keys, { order = [], context = {}, lastUsed = {}, name = (a) => a.address } = {}) {
  const families = [];
  for (const r of rows) if (r.depth && families.length) families.at(-1).push(r); else families.push([r]);
  const place = (a) => { const i = order.indexOf(a.address); return i < 0 ? order.length : i; };
  const by = {
    project: (a, b) => String(a.space_name ?? "").localeCompare(String(b.space_name ?? "")),
    name: (a, b) => name(a).localeCompare(name(b)),
    time: (a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || 0,
    context: (a, b) => (context[b.address] ?? 0) - (context[a.address] ?? 0),
    mine: (a, b) => place(a) - place(b),
    recent: (a, b) => (lastUsed[b.address] ?? 0) - (lastUsed[a.address] ?? 0),
  };
  const used = keys.map((k) => by[k]).filter(Boolean);
  return families.sort(([a], [b]) => { for (const f of used) { const n = f(a, b); if (n) return n; } return 0; }).flat();
}

// Takes `from` out and puts it where `to` was.
export function moved(list, from, to) {
  const at = list.indexOf(to), out = list.filter((x) => x !== from);
  if (at < 0 || out.length === list.length) return list;
  out.splice(at, 0, from);
  return out;
}

// The repository's folder name, from git's common directory; else the folder's own.
export function projectName(cwd, common) {
  const last = (path) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return common ? last(common.replace(/[\\/]\.git[\\/]?$/, "")) : last(cwd);
}
