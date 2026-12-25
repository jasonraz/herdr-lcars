// Pure: an issue carrying itself from queued to ready. The bar does what `step` asks.

export const ROUNDS = 3;
const RUNNING = new Set(["starting", "working", "checking", "fixing", "reviewing"]);
export const running = (jobs) => jobs.filter((j) => RUNNING.has(j.stage)).length;

// `facts`: the agent in the job's worktree ({status}), whether checks are set, a check
// result, and the reviewer's findings. Returns the changed job and what to do, or null.
export function step(job, facts, jobs, max) {
  const to = (stage, action = null, more = {}) => ({ job: { ...job, ...more, stage }, action });
  const status = facts.agent?.status;
  switch (job.stage) {
    case "queued":
      // START asked for this one, so it does not wait for a place in the queue
      return job.now || running(jobs) < max ? to("starting", "start") : null;
    case "starting":
      // finished before a tick could see it working counts too
      return status === "working" || status === "done" ? to("working", null, { seen: true }) : null;
    case "working":
      if (status === "working") return job.seen ? null : to("working", null, { seen: true });
      // only an agent seen working can have finished
      if (!job.seen || (status !== "done" && status !== "idle")) return null;
      if (!job.auto) return to("ready");
      if (facts.checks) return to("checking", "check");
      return job.reviewed ? to("ready") : to("reviewing", "review");
    case "checking":
      if (!facts.result) return null;
      if (facts.result.ok) return job.reviewed ? to("ready") : to("reviewing", "review");
      return (job.round ?? 0) < ROUNDS ? to("fixing", "fix", { round: (job.round ?? 0) + 1 }) : to("stuck");
    case "fixing":
      return status === "working" ? to("working", null, { seen: true }) : null;
    case "reviewing":
      if (!facts.findings) return null;
      return facts.findings.length ? to("findings", null, { findings: facts.findings, reviewed: true }) : to("ready", null, { reviewed: true });
    default:
      return null;
  }
}

// The reviewer writes a JSON array of strings. Anything else is not yet an answer.
export function parseFindings(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.slice(0, 30).map((f) => (typeof f === "string" ? f : JSON.stringify(f)).slice(0, 600)) : null;
  } catch { return null; }
}

export const reviewPrompt = (file) =>
  "Review this checkout's changes against the branch it started from. Do not change any files. " +
  `Write your findings, most serious first, to ${file} as a JSON array of strings, one finding each ([] if there are none).`;

export const worktreePath = (home, repo, branch) => `${home}/.herdr/worktrees/${repo}/${branch.replace(/\//g, "-")}`;
