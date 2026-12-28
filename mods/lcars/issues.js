// The board: this repository's open GitHub issues, by their project State when they have one. Trusted repos only.

import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { exec, panes, run, readTextFile, writeTextFile, shared, props, theme, checking } from "herdr";
import { jobs, setJobs, patchJob, queue, sendTo, atLimit } from "./background.js";
import { identify, isTrusted } from "./trust.js";
import { COLUMNS, STATE_COLUMNS, board, worktrees, toIssues, toStates, sealOf, ticket } from "./logic.js";
import { ORANGE, GOLD, BLUE, LILAC, INK, frame, pill, close } from "./ui.js";

const colors = () => [LILAC, "#99ccff", "#ff5555", GOLD, BLUE, "#9999cc"];

const STATE_QUERY = `query($owner:String!,$repo:String!,$endCursor:String){repository(owner:$owner,name:$repo){
  issues(states:OPEN,first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{number projectItems(first:10){nodes{
    project{closed} state:fieldValueByName(name:"State"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}}`;

export class Issues {
  constructor(cx) {
    this.ticked = new Set();
    this.ok = new Set(); // outsiders' texts you approved, as number and text
    this.skip = new Set();
    if (checking()) return;
    this.load(cx);
    cx.timer.every(60000, (cx) => this.load(cx));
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
        const dir = await identify((args) => exec("git", args, { cwd, on }));
        this.dir = dir;
        if (!isTrusted(shared("lcars.trusted"), on, dir)) throw new Error("Trust this repository first, in the Git panel.");
        let unread = null;
        const [issues, prs, trees, states] = await Promise.all([
          call("gh", ["api", "--paginate", "--slurp", "repos/{owner}/{repo}/issues?state=open&per_page=100"]),
          call("gh", ["pr", "list", "--state", "all", "--limit", "100", "--json", "number,title,headRefName,state"]),
          call("git", ["worktree", "list", "--porcelain"]),
          call("gh", ["api", "graphql", "--paginate", "--slurp", "-F", "owner={owner}", "-F", "repo={repo}", "-f", `query=${STATE_QUERY}`])
            .then((out) => toStates(JSON.parse(out)))
            // a gh login without the project scope still gets the guessed board
            .catch((e) => { unread = String(e).slice(0, 200); return {}; }),
        ]);
        this.data = { issues: toIssues(JSON.parse(issues).flat()), prs: JSON.parse(prs), trees: worktrees(trees), states };
        this.root = (await call("git", ["rev-parse", "--show-toplevel"])).replace(/\n$/, "");
        this.note = unread && `PROJECT STATE NOT READ, SO COLUMNS ARE GUESSED. TRY: gh auth refresh -s read:project (${unread})`;
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.loading = false;
      cx.notify();
    });
  }

  // The whole ticket, over the board.
  view(card, cx) {
    const { cwd, on } = props();
    const viewing = (this.viewing = { card });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", ["issue", "view", String(card.number), "--json", "state,author,assignees,labels,body,comments"], { cwd, on, timeout: 60000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        viewing.text = ticket(JSON.parse(r.stdout));
      } catch (e) { viewing.text = String(e).slice(0, 300); }
      cx.notify();
    });
  }

  detail() {
    const { card, text } = this.viewing;
    return frame(`#${card.number} · ${card.column}`, v_flex().flex_1().min_h(0).gap(8)
      .child(div().flex_none().text_size(18).child(card.title))
      .child(div().flex_1().min_h(0).child(!text ? div().child("ASKING GITHUB…")
        : TextView.markdown(`ticket-${card.number}`, text).raw_html(false).selectable(true).scrollable(true)
          // web links only: a ticket can be anyone's words
          .on_link_click((url) => { if (/^https?:\/\//i.test(url)) exec("sh", ["-c", 'open "$1" 2>/dev/null || xdg-open "$1"', "sh", url]).catch(() => {}); })))
      .child(h_flex().flex_none().gap(6)
        .child(pill("back", ORANGE, "BACK TO BOARD", (_e, cx) => { this.viewing = null; cx.notify(); }))
        .child(pill("on-github", LILAC, "OPEN ON GITHUB", () => this.web({ number: card.number })))));
  }

  // Saves the text you said yes to, after making sure it is still what GitHub holds.
  async approve(card) {
    const { cwd, on } = props();
    if (on) throw new Error("An outsider's issue can only be started on this computer.");
    const r = await exec("gh", ["api", `repos/{owner}/{repo}/issues/${card.number}`], { cwd, timeout: 60000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
    if (sealOf(JSON.parse(r.stdout)) !== card.seal) {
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
    if (card.outside && !this.ok.has(`${card.number} ${card.seal}`)) { this.reading = [card]; return cx.notify(); }
    if (atLimit()) { this.note = "The limit of agents at once is reached (Settings)."; return cx.notify(); }
    if (props().on) { this.note = "Worktrees are made on this computer only."; return cx.notify(); }
    this.starting = card.number;
    cx.spawn(async (cx) => {
      try {
        const approved = card.outside ? await this.approve(card) : null;
        const name = this.dir.replace(/\/\.git$/, "").split("/").pop();
        // the top bar does the work, so closing the board does not lose it
        queue([{ ...card, approved }], { root: this.root, dir: this.dir, name, space: props().space, auto: false, now: true });
        this.note = `STARTING #${card.number}. WATCH IT BELOW.`;
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.starting = null;
      cx.notify();
    });
  }

  // Ticked cards become jobs the top bar works through.
  queueTicked(cards, cx) {
    const picked = cards.filter((c) => this.ticked.has(c.number) && c.column === "TO DO" && !c.tree);
    if (!picked.length || this.queuing) return;
    if (props().on) { this.note = "THE QUEUE RUNS ON THIS COMPUTER ONLY."; return cx.notify(); }
    const unread = picked.filter((c) => c.outside && !this.ok.has(`${c.number} ${c.seal}`));
    if (unread.length) { this.reading = unread; return cx.notify(); }
    this.queuing = true;
    cx.spawn(async (cx) => {
      try {
        const approved = [];
        for (const c of picked) approved.push(c.outside ? { ...c, approved: await this.approve(c) } : c);
        const name = this.dir.replace(/\/\.git$/, "").split("/").pop();
        queue(approved, { root: this.root, dir: this.dir, name, space: props().space, auto: Boolean(this.auto) });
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
    // an issue with a job is already on its way
    const taken = jobs().some((j) => j.id === `${this.dir}#${c.number}`);
    const free = c.column === "TO DO" && !c.tree && !taken;
    const action = c.terminal ? ["GO", () => { close(); run("pane.focus", { terminal: c.terminal }); }]
      : free ? ["START", (_e, cx) => this.start(c, cx)]
      : null;
    return v_flex().flex_none().gap(5).p(8).rounded(8).bg(t.raised).border_l(5).border_color(color)
      // only this part opens the ticket, so the buttons below don't
      .child(v_flex().id(`view-${c.number}`).gap(3).cursor_pointer().hover((s) => s.opacity(0.8)).on_click((_e, cx) => this.view(c, cx))
        .child(div().text_size(13).child(`#${c.number} ${c.title}`))
        .child(div().text_size(11).text_color(c.assignees.length ? GOLD : t.dim).child(c.assignees.join(", ").toUpperCase() || "UNASSIGNED")))
      .when(c.waiting, (el) => el.child(div().text_size(11).text_color(t.blocked).child("AGENT NEEDS YOU")))
      .when(Boolean(c.outside), (el) => el.child(div().text_size(11).text_color(t.blocked).child(`OUTSIDE AUTHOR: ${c.outside}`)))
      .child(h_flex().gap(6)
        .when(free, (el) => el.child(pill(`tick-${c.number}`, this.ticked.has(c.number) ? GOLD : t.raised, this.ticked.has(c.number) ? "✓" : "＋",
          (_e, cx) => { if (!this.ticked.delete(c.number)) this.ticked.add(c.number); cx.notify(); }).when(!this.ticked.has(c.number), (p) => p.text_color(t.foreground))))
        .when(Boolean(action), (el) => el.child(pill(`act-${c.number}`, ORANGE, action[0], action[1])))
        .child(pill(`web-${c.number}`, LILAC, c.pr ? `PR #${c.pr}` : "OPEN", () => this.web(c))));
  }

  // The very text an agent would get. Nothing is rendered, so comments and markup show.
  reader(t) {
    return frame("READ BEFORE APPROVING", v_flex().flex_1().min_h(0).gap(8)
      .child(v_flex().id("sealed").flex_1().min_h(0).gap(2).overflow_y_scrollbar().font_family("JetBrains Mono").text_size(12)
        .children(this.reading.flatMap((c) => [
          div().flex_none().pt(8).text_color(t.blocked).child(`#${c.number} BY ${c.outside}, NOT PART OF THIS REPO`),
          ...c.seal.split("\n").map((line) => div().flex_none().child(line || " ")),
        ])))
      .child(h_flex().flex_none().gap(6)
        .child(pill("approve-text", ORANGE, "APPROVE AS SHOWN", (_e, cx) => {
          for (const c of this.reading) this.ok.add(`${c.number} ${c.seal}`);
          this.reading = null;
          this.note = "APPROVED. PRESS START OR QUEUE AGAIN.";
          cx.notify();
        }))
        .child(pill("refuse-text", LILAC, "BACK", (_e, cx) => { this.reading = null; cx.notify(); }))));
  }

  render() {
    const t = theme();
    if (this.reading) return this.reader(t);
    if (this.viewing) return this.detail();
    const cards = this.data ? board(this.data.issues, this.data.prs, this.data.trees, panes(), props().on, this.data.states) : [];
    const tracked = Object.keys(this.data?.states ?? {}).length > 0;
    const backlog = cards.filter((c) => c.column === "BACKLOG").length;
    const COLORS = colors(), mine = jobs().filter((j) => j.dir === this.dir);
    const tools = [
      // counted, not listed: it would bury everything else
      ...(backlog ? [div().flex_none().text_color(t.muted).child(`BACKLOG ${backlog}`)] : []),
      pill("auto", this.auto ? GOLD : t.raised, this.auto ? "✓ AUTOPILOT" : "AUTOPILOT", (_e, cx) => { this.auto = !this.auto; cx.notify(); })
        .when(!this.auto, (el) => el.text_color(t.foreground)),
      pill("queue", ORANGE, `QUEUE ${this.ticked.size}`, (_e, cx) => this.queueTicked(cards, cx)),
    ];
    return frame("BOARD", v_flex().flex_1().min_h(0).gap(8)
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .when(!this.data && !this.note, (el) => el.child(div().text_color(t.muted).child("ASKING GITHUB…")))
      .child(h_flex().flex_1().min_h(0).gap(6).children((tracked ? STATE_COLUMNS : COLUMNS).map((name, i) => {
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
