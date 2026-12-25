// Pure: what the crew is up to, and where to draw it.

// `trees`: [{root, repo, files, agents}]. Files changed in two checkouts of one repository.
export function collisions(trees) {
  const seen = new Map();
  for (const t of trees) for (const file of t.files) {
    const key = `${t.repo}\0${file}`;
    seen.set(key, [...(seen.get(key) ?? []), t]);
  }
  const out = {};
  for (const [key, list] of seen) {
    if (list.length < 2) continue;
    for (const t of list) for (const a of t.agents) (out[a] ??= []).push(key.split("\0")[1]);
  }
  return out;
}

// From `git status --porcelain -z --no-renames`.
export const changedFiles = (text) => text.split("\0").filter(Boolean).map((e) => e.slice(3));

// Claude Code names a project's log folder after its path.
export const claudeFolder = (home, cwd) => `${home}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}`;

// Tokens in the context at the last turn, from log lines.
export function contextTokens(text) {
  for (const line of text.split("\n").reverse()) {
    try {
      const u = JSON.parse(line).message?.usage;
      if (u) return (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    } catch { /* a cut-off line */ }
  }
  return null;
}

// Crew rows as [space, [[lead, helpers]]], spaces in the order their first lead appears.
export function families(rows) {
  const spaces = new Map();
  let family = null;
  for (const r of rows) {
    if (r.depth) { family?.[1].push(r); continue; }
    family = [r, []];
    spaces.set(r.space_name ?? "", [...(spaces.get(r.space_name ?? "") ?? []), family]);
  }
  return [...spaces];
}

// `trees`: [{repo, loose: [files], commits: {sha: [files]}}]. Each tree's own files.
export function ownFiles(trees) {
  return trees.map((t) => {
    const others = trees.filter((o) => o !== t && o.repo === t.repo);
    const mine = Object.entries(t.commits).filter(([sha]) => !others.some((o) => o.commits[sha])).flatMap(([, files]) => files);
    return { ...t, files: [...new Set([...t.loose, ...mine])] };
  });
}

// From `git log --format=%x01%H --name-only`.
export const commitFiles = (text) => Object.fromEntries(text.split("\x01").filter(Boolean)
  .map((block) => { const [sha, ...files] = block.split("\n").filter(Boolean); return [sha, files]; }));
