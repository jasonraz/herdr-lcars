// What the top bar does while it sits there: moves queued issues along, runs checks when
// an agent finishes, and notes who is filling their context or editing the same file.

import { exec, hc, run, agents, panes, knownAgents, shared, setShared, readTextFile, home, spaces } from "herdr";
import { step, parseFindings, reviewPrompt, worktreePath } from "./pilot.js";
import { collisions, ownFiles, commitFiles, changedFiles, claudeFolder, contextTokens } from "./sense.js";
import { codexStats } from "./extras.js";
import { inCheckout, issueBranch, issuePrompt, tail } from "./logic.js";
import { call, trusted, addWorktree } from "./repo.js";
import { isTrusted } from "./trust.js";

// A cap on agents working at once, across every repository. 0 is no cap.
export const atLimit = () => {
  const limit = shared("lcars.limit") ?? 0;
  // an agent being set up counts before it reports anything
  return limit > 0 && agents().filter((a) => a.status === "working").length + jobs().filter((j) => j.stage === "starting").length >= limit;
};

export const jobs = () => shared("lcars.jobs") ?? [];
export const setJobs = (list) => setShared("lcars.jobs", list);
// Read again at the moment of writing: the board may have changed the list meanwhile.
export const patchJob = (id, patch) => setJobs(jobs().map((j) => (j.id === id ? { ...j, ...patch } : j)));

// Never to a bare shell (the agent may have exited) or to one waiting for an answer.
export async function sendTo(job, text) {
  const p = inCheckout(panes(), job.path, null).find((x) => x.terminal === job.terminal);
  if (!p?.status || p.status === "blocked") throw new Error("The agent is gone or waiting for an answer.");
  const r = await hc(["send", "--", job.terminal, text]);
  if (r.code !== 0) throw new Error(r.stderr || r.stdout);
}

// Minutes a stage may wait on something that may never come.
const LIMIT = { starting: 10, reviewing: 30 };

const REVIEW_FILE = ".lcars-review.json";
const busy = new Set();
const once = (key, work) => {
  if (busy.has(key)) return;
  busy.add(key);
  work().finally(() => busy.delete(key));
};

async function installed() {
  const found = (await knownAgents()).find((a) => a.installed && (a.key === "claude" || a.key === "codex"));
  if (!found) throw new Error("Neither Claude Code nor Codex is installed.");
  return found;
}

// The check command is only ever what you typed.
export async function runCheck(root, command) {
  try {
    const r = await exec("sh", ["-lc", command], { cwd: root, timeout: 600000 });
    return { ok: r.code === 0, at: Date.now(), command, lines: tail(`${r.stdout}\n${r.stderr}`, 8) };
  } catch (e) { return { ok: false, at: Date.now(), command, lines: [String(e).slice(0, 300)] }; }
}

async function act(action, job) {
  const checks = shared("lcars.checks")?.[job.dir];
  // trust may have been withdrawn since the job was queued
  if (!isTrusted(shared("lcars.trusted"), null, job.dir)) throw new Error("Repository is no longer trusted.");
  if (action === "start") {
    // from the default branch, never from whatever happened to be on screen
    const main = job.dir.replace(/\/\.git$/, "");
    const head = await exec("git", ["rev-parse", "--verify", "-q", "origin/HEAD"], { cwd: main });
    const base = head.code === 0 ? "origin/HEAD" : "HEAD";
    await addWorktree(job.dir, job.path, job.branch, base);
    const agent = await installed();
    run("tab.new", { space: job.space, name: `#${job.number}`, folder: job.path, argv: agent.run, task: issuePrompt(job.number, job.approved), focus: false });
    // the wait for the agent starts now, not before a long setup
    patchJob(job.id, { at: Date.now() });
  } else if (action === "check") {
    patchJob(job.id, { result: null });
    once(`check ${job.id}`, async () => patchJob(job.id, { result: await runCheck(job.path, checks) }));
  } else if (action === "fix") {
    await sendTo(job, `The check \`${checks}\` fails here. Run it and fix what it reports.`);
  } else if (action === "review") {
    await exec("rm", ["-f", `${job.path}/${REVIEW_FILE}`]);
    const agent = await installed();
    run("tab.new", { space: job.space, name: `review #${job.number}`, folder: job.path, argv: agent.run, task: reviewPrompt(REVIEW_FILE), focus: false });
  }
}

async function advance(id) {
  const all = jobs(), job = all.find((j) => j.id === id);
  if (!job) return;
  const here = inCheckout(panes(), job.path, null).filter((p) => p.status);
  // the worker is the first agent seen there; a later reviewer is not it
  const agent = job.terminal ? here.find((p) => p.terminal === job.terminal) : here[0];
  const stuck = (note) => patchJob(id, { stage: "stuck", note });
  if (job.terminal && panes().length && ["starting", "working", "fixing"].includes(job.stage) && !agent?.status) return stuck("AGENT GONE");
  if (LIMIT[job.stage] && !(job.stage === "starting" && agent?.status) && Date.now() - (job.at ?? 0) > LIMIT[job.stage] * 60000) {
    return stuck(job.stage === "starting" ? "NO AGENT APPEARED" : "NO REVIEW ARRIVED");
  }
  // a restart loses the running check, so run it again
  if (job.stage === "checking" && !job.result && !busy.has(`check ${id}`)) return act("check", job).catch((e) => stuck(String(e).slice(0, 200)));
  const facts = { agent, checks: Boolean(shared("lcars.checks")?.[job.dir]), result: job.result };
  if (job.stage === "reviewing") {
    facts.findings = parseFindings((await readTextFile(`${job.path}/${REVIEW_FILE}`).catch(() => null)) ?? "");
    if (facts.findings) await exec("rm", ["-f", `${job.path}/${REVIEW_FILE}`]);
  }
  if (job.stage === "queued" && atLimit()) return;
  const next = step(job, facts, all, shared("lcars.queue")?.max ?? 2);
  if (!next) return;
  const terminal = job.terminal ?? (next.job.stage === "working" ? agent?.terminal : undefined);
  patchJob(id, { ...next.job, terminal, ...(next.job.stage !== job.stage && { at: Date.now() }) });
  if (!next.action) return;
  try { await act(next.action, { ...next.job, terminal }); }
  catch (e) { patchJob(id, { stage: "stuck", note: String(e).slice(0, 200) }); }
}

// shortcut: a fix that finishes between two ticks is never seen working and waits; DROP it or push it along by hand.
export function tick() {
  launch();
  for (const j of jobs()) once(j.id, () => advance(j.id));
}

export function queue(cards, { root, dir, name, space, auto, now = false }) {
  const known = new Set(jobs().map((j) => j.id));
  const added = cards.filter((c) => !known.has(`${dir}#${c.number}`)).map((c) => {
    const branch = issueBranch(c);
    return { id: `${dir}#${c.number}`, number: c.number, title: c.title, approved: c.approved ?? null, root, dir, space, auto, now, branch, path: worktreePath(home(), name, branch), stage: "queued" };
  });
  setJobs([...jobs(), ...added]);
}

// A task in its own worktree, asked for by the Start dialog. Taken off the list first, so it happens once.
function launch() {
  const [next, ...rest] = shared("lcars.launches") ?? [];
  if (!next) return;
  setShared("lcars.launches", rest);
  once(`launch ${next.path}`, async () => {
    try {
      await addWorktree(next.dir, next.path, next.branch, next.base);
      run("tab.new", { space: next.space, folder: next.path, argv: next.argv, ...(next.task ? { task: next.task } : {}) });
    } catch (e) { setShared("lcars.notice", `${next.branch}: ${String(e).slice(0, 200)}`); }
  });
}

const last = new Map();

// When an agent finishes in a repository with checks on finish, run them.
export function watchFinish() {
  for (const p of panes()) {
    if (!p.status || !p.terminal || p.terminal.includes("/")) continue;
    const before = last.get(p.terminal);
    last.set(p.terminal, p.status);
    if (before !== "working" || (p.status !== "done" && p.status !== "idle")) continue;
    if (jobs().some((j) => inCheckout([p], j.path, null).length)) continue;
    once(`auto ${p.cwd}`, async () => {
      let repo;
      try { repo = await trusted(p.cwd, null); } catch { return; }
      const command = shared("lcars.autocheck")?.[repo.dir] ? shared("lcars.checks")?.[repo.dir] : null;
      if (!command) return;
      const result = await runCheck(repo.root, command);
      setShared("lcars.results", { ...shared("lcars.results"), [repo.root]: result });
    });
  }
}

// Context size per Claude agent, and files changed in two checkouts of one repository.
export function sense() {
  once("sense", async () => {
    const live = panes().filter((p) => p.status && p.terminal && p.cwd && !p.terminal.includes("/"));
    const trees = new Map(), context = {}, branches = {}, used = {};
    for (const p of live) {
      try {
        const repo = await trusted(p.cwd, null);
        if (!trees.has(repo.root)) {
          // takes no index lock, so it never trips up an agent's own git
          const status = await call("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain", "-z", "--no-renames"], repo.root);
          const branch = (await call("git", ["branch", "--show-current"], repo.root)).trim();
          // what the branch committed collides just as much as what is still loose
          const log = await exec("git", ["-c", "core.quotePath=false", "log", "--no-show-signature", "--no-ext-diff", "--format=%x01%H", "--name-only", "origin/HEAD..HEAD"], { cwd: repo.root });
          trees.set(repo.root, { root: repo.root, repo: repo.dir, branch, loose: changedFiles(status), commits: log.code === 0 ? commitFiles(log.stdout) : {}, agents: [] });
        }
        trees.get(repo.root).agents.push(p.terminal);
        branches[p.terminal] = trees.get(repo.root).branch;
      } catch { /* untrusted or not a repository */ }
    }
    // Only a lone Claude agent in a folder can be matched to that folder's newest log.
    const names = new Map(agents().map((a) => [a.address, a.program?.name ?? a.app ?? ""]));
    const claude = live.filter((p) => /claude/i.test(names.get(p.terminal) ?? ""));
    for (const p of claude) {
      if (claude.some((o) => o !== p && o.cwd === p.cwd)) continue;
      const r = await exec("sh", ["-c", 'f=$(ls -t "$1"/*.jsonl 2>/dev/null | head -1); [ -n "$f" ] && tail -n 40 "$f"', "sh", claudeFolder(home(), p.cwd)]);
      const tokens = r.code === 0 ? contextTokens(r.stdout) : null;
      if (tokens) context[p.terminal] = tokens;
    }
    const codex = live.filter((p) => /codex/i.test(names.get(p.terminal) ?? ""));
    for (const p of codex) {
      if (codex.some((o) => o !== p && o.cwd === p.cwd)) continue;
      const r = await exec("sh", ["-c", 'for f in $(ls -t "$1"/*/*/*/rollout-*.jsonl 2>/dev/null | head -30); do head -n 1 "$f" | grep -qF "\\"cwd\\":\\"$2\\"" && { tail -n 80 "$f"; break; }; done', "sh", `${home()}/.codex/sessions`, p.cwd]);
      const stats = r.code === 0 ? codexStats(r.stdout) : null;
      if (stats?.context) context[p.terminal] = stats.context;
      if (stats?.used) used[p.terminal] = stats.used;
    }
    const next = { context, branches, used, collisions: collisions(ownFiles([...trees.values()])) };
    if (JSON.stringify(next) !== JSON.stringify(shared("lcars.sense"))) setShared("lcars.sense", next);
  });
}

export const currentSpace = () => spaces().find((s) => s.active)?.id;
