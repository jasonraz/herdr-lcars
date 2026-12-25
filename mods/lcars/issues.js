// The board: this repository's GitHub issues, from To do to Merged. Trusted repos only.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, panes, knownAgents, run, home, readTextFile, writeTextFile, shared, props, theme, checking } from "herdr";
import { jobs, setJobs, patchJob, queue, sendTo, atLimit } from "./background.js";
import { addWorktree } from "./repo.js";
import { worktreePath } from "./pilot.js";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";
import { COLUMNS, board, worktrees, issueBranch, issuePrompt, toIssues, sealOf } from "./logic.js";
import { ORANGE, GOLD, BLUE, LILAC, INK, frame, pill, close } from "./ui.js";

const colors = () => [LILAC, "#99ccff", "#ff5555", GOLD, BLUE, "#9999cc"];

export class Issues {
  constructor(cx) {
    this.ticked = new Set();
    this.skip = new Set();
    if (checking()) return;
    this.load(cx);
    cx.timer.every(30000, (cx) => this.load(cx));
  }

  load(cx) {
    this.cx = cx;
    if (this.loading) return;
    this.loading = true;
    const { cwd, on } = props();
    const call = async (cmd, args) => {
      const r = await exec(cmd, args, { cwd, on, timeout: 60000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
      return r.stdout;
    };
    cx.spawn(async (cx) => {
      try {
        const dir = repoId(await call("git", IDENTIFY));
        this.dir = dir;
        if (!isTrusted(shared("lcars.trusted"), on, dir)) throw new Error("Trust this repository first, in the Git panel.");
        const [issues, prs, trees] = await Promise.all([
          call("gh", ["api", "repos/{owner}/{repo}/issues?state=open&per_page=100"]),
          call("gh", ["pr", "list", "--state", "all", "--limit", "50", "--json", "number,title,headRefName,state"]),
          call("git", ["worktree", "list", "--porcelain"]),
        ]);
        this.data = { issues: toIssues(JSON.parse(issues)), prs: JSON.parse(prs), trees: worktrees(trees) };
        this.root = (await call("git", ["rev-parse", "--show-toplevel"])).trim();
        this.note = null;
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.loading = false;
      cx.notify();
    });
  }

  // Saves the text you said yes to, after making sure it is still what GitHub holds.
  async approve(card) {
    const { cwd, on } = props();
    if (on) throw new Error("An outsider's issue can only be started on this computer.");
    const r = await exec("gh", ["api", `repos/{owner}/{repo}/issues/${card.number}`], { cwd, timeout: 60000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
    if (sealOf(JSON.parse(r.stdout)) !== card.seal) {
      this.armed = null;
      this.load(this.cx);
      throw new Error(`#${card.number} WAS EDITED. READ IT AGAIN.`);
    }
    const path = `${this.dir}/lcars-issue-${card.number}.md`;
    await writeTextFile(path, card.seal, await readTextFile(path));
    return path;
  }

  // A worktree on the issue's branch with an agent told to read the issue.
  start(card, cx) {
    const { on, space } = props();
    if (this.starting) return;
    // The agent will read this text: someone from outside gets a look from you first.
    if (card.outside && this.armed !== `${card.number} ${card.seal}`) {
      this.armed = `${card.number} ${card.seal}`;
      this.note = `#${card.number} IS BY ${card.outside}, WHO IS NOT PART OF THIS REPO. READ IT (OPEN), THEN PRESS START AGAIN.`;
      cx.notify();
      return;
    }
    this.starting = card.number;
    cx.spawn(async (cx) => {
      try {
        const agent = (await knownAgents({ on })).find((a) => a.installed && (a.key === "claude" || a.key === "codex"));
        if (!agent) throw new Error("Neither Claude Code nor Codex is installed there.");
        const branch = issueBranch(card);
        const approved = card.outside ? await this.approve(card) : null;
        if (on) throw new Error("Worktrees are made on this computer only.");
        if (atLimit()) throw new Error("The limit of agents at once is reached (Settings).");
        const main = this.dir.replace(/\/\.git$/, "");
        const path = worktreePath(home(), main.split("/").pop(), branch);
        this.note = `SETTING UP #${card.number}…`;
        cx.notify();
        const head = await exec("git", ["rev-parse", "--verify", "-q", "origin/HEAD"], { cwd: main });
        await addWorktree(this.dir, path, ["--no-track", "-b", branch, path, head.code === 0 ? "origin/HEAD" : "HEAD"]);
        close();
        run("tab.new", { space, name: `#${card.number}`, folder: path, argv: agent.run, task: issuePrompt(card.number, approved) });
      } catch (e) { this.note = String(e); this.starting = null; cx.notify(); }
    });
  }

  queueTicked(cards, cx) {
    const picked = cards.filter((c) => this.ticked.has(c.number) && c.column === "TO DO");
    if (!picked.length) return;
    if (props().on) { this.note = "THE QUEUE RUNS ON THIS COMPUTER ONLY."; return cx.notify(); }
    const outside = picked.filter((c) => c.outside).map((c) => `#${c.number}`);
    const armed = JSON.stringify(picked.filter((c) => c.outside).map((c) => [c.number, c.seal]));
    if (outside.length && this.armed !== armed) {
      this.armed = armed;
      this.note = `${outside.join(", ")} CAME FROM OUTSIDE THIS REPO. READ THEM, THEN PRESS QUEUE AGAIN.`;
      return cx.notify();
    }
    const name = this.dir.replace(/\/\.git$/, "").split("/").pop();
    if (this.queuing) return;
    this.queuing = true;
    cx.spawn(async (cx) => {
      try {
        const cardsIn = [];
        for (const c of picked) cardsIn.push(c.outside ? { ...c, approved: await this.approve(c) } : c);
        queue(cardsIn, { root: this.root, dir: this.dir, name, space: props().space, auto: Boolean(this.auto) });
        this.ticked.clear();
        this.note = null;
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.queuing = false;
      cx.notify();
    });
  }

  // Only what you left ticked goes back, quoted: it is a reviewer's words, not yours.
  sendBack(job, cx) {
    const picked = job.findings.filter((_f, i) => !this.skip.has(`${job.id} ${i}`));
    if (!picked.length || this.sending) return;
    this.sending = true;
    cx.spawn(async (cx) => {
      try {
        await sendTo(job, `A reviewer reported these about your changes. Check each, and fix the ones that are real: ${picked.map((f) => JSON.stringify(f)).join(" ; ")}`);
        patchJob(job.id, { stage: "fixing", findings: [], at: Date.now() });
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.sending = false;
      cx.notify();
    });
  }

  job(t, j) {
    const stuck = j.stage === "stuck" ? ` · ${j.note ?? "CHECKS STILL FAIL"}` : "";
    return v_flex().flex_none().gap(3).px(8).py(4).rounded(8).bg(t.raised)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().child(`#${j.number} ${j.title}`))
        .child(div().flex_none().text_color(j.stage === "stuck" ? t.blocked : GOLD)
          .child(`${j.stage.toUpperCase()}${j.round ? ` · ROUND ${j.round}` : ""}${j.auto ? " · AUTO" : ""}${stuck}`))
        .child(pill(`drop-${j.number}`, LILAC, "DROP", () => setJobs(jobs().filter((x) => x.id !== j.id)))))
      .children((j.stage === "findings" ? j.findings : []).map((f, i) => {
        const key = `${j.id} ${i}`;
        return h_flex().id(`finding-${j.number}-${i}`).gap(8).text_size(12).cursor_pointer()
          .on_click((_e, cx) => { if (!this.skip.delete(key)) this.skip.add(key); cx.notify(); })
          .child(div().flex_none().w(14).child(this.skip.has(key) ? "☐" : "☑"))
          .child(div().flex_1().child(f));
      }))
      .when(j.stage === "findings", (el) => el.child(h_flex().child(pill(`send-${j.number}`, ORANGE, "SEND TICKED BACK", (_e, cx) => this.sendBack(j, cx)))));
  }

  web(card) {
    const { cwd, on } = props();
    const args = card.pr ? ["pr", "view", String(card.pr), "--web"] : ["issue", "view", String(card.number), "--web"];
    exec("gh", args, { cwd, on }).catch((e) => { this.note = String(e); });
  }

  card(t, c, color) {
    const action = c.column === "TO DO" ? ["START", (_e, cx) => this.start(c, cx)]
      : c.terminal ? ["GO", () => { close(); run("pane.focus", { terminal: c.terminal }); }]
      : null;
    return v_flex().flex_none().gap(5).p(8).rounded(8).bg(t.raised).border_l(5).border_color(color)
      .child(div().text_size(13).child(`#${c.number} ${c.title}`))
      .when(Boolean(c.outside), (el) => el.child(div().text_size(11).text_color(t.blocked).child(`OUTSIDE AUTHOR: ${c.outside}`)))
      .child(h_flex().gap(6)
        .when(c.column === "TO DO", (el) => el.child(pill(`tick-${c.number}`, this.ticked.has(c.number) ? GOLD : t.raised, this.ticked.has(c.number) ? "✓" : "＋",
          (_e, cx) => { if (!this.ticked.delete(c.number)) this.ticked.add(c.number); cx.notify(); }).when(!this.ticked.has(c.number), (p) => p.text_color(t.foreground))))
        .when(Boolean(action), (el) => el.child(pill(`act-${c.number}`, ORANGE, action[0], action[1])))
        .child(pill(`web-${c.number}`, LILAC, c.pr ? `PR #${c.pr}` : "OPEN", () => this.web(c))));
  }

  render() {
    const t = theme();
    const cards = this.data ? board(this.data.issues, this.data.prs, this.data.trees, panes(), props().on) : [];
    const COLORS = colors(), mine = jobs().filter((j) => j.dir === this.dir);
    const tools = [
      pill("auto", this.auto ? GOLD : t.raised, this.auto ? "✓ AUTOPILOT" : "AUTOPILOT", (_e, cx) => { this.auto = !this.auto; cx.notify(); })
        .when(!this.auto, (el) => el.text_color(t.foreground)),
      pill("queue", ORANGE, `QUEUE ${this.ticked.size}`, (_e, cx) => this.queueTicked(cards, cx)),
    ];
    return frame("BOARD", v_flex().flex_1().min_h(0).gap(8)
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .when(!this.data && !this.note, (el) => el.child(div().text_color(t.muted).child("ASKING GITHUB…")))
      .child(h_flex().flex_1().min_h(0).gap(6).children(COLUMNS.map((name, i) => {
        const mine = cards.filter((c) => c.column === name);
        return v_flex().flex_1().min_w(0).h_full().gap(6)
          .child(div().flex_none().h(24).px(10).flex().items_center().rounded_tl(12).bg(COLORS[i]).text_color(INK)
            .child(`${name} ${mine.length}`))
          .child(v_flex().id(`col-${i}`).flex_1().min_h(0).gap(6).overflow_y_scrollbar()
            .children(mine.map((c) => this.card(t, c, COLORS[i]))));
      })))
      .when(mine.length > 0, (el) => el.child(v_flex().id("jobs").max_h(220).flex_none().gap(4).overflow_y_scrollbar()
        .children(mine.map((j) => this.job(t, j))))), tools);
  }
}
