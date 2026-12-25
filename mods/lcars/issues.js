// The board: this repository's GitHub issues, from To do to Merged. Trusted repos only.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, panes, knownAgents, run, openOverlay, shared, props, theme, checking } from "herdr";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";
import { COLUMNS, board, worktrees, issueBranch, issuePrompt } from "./logic.js";
import { ORANGE, GOLD, BLUE, LILAC, INK, frame, pill, close } from "./ui.js";

const COLORS = [LILAC, "#99ccff", "#ff5555", GOLD, BLUE, "#9999cc"];

export class Issues {
  constructor(cx) {
    if (checking()) return;
    this.load(cx);
    cx.timer.every(30000, (cx) => this.load(cx));
  }

  load(cx) {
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
        if (!isTrusted(shared("lcars.trusted"), on, dir)) throw new Error("Trust this repository first, in the Git panel.");
        const [issues, prs, trees] = await Promise.all([
          call("gh", ["issue", "list", "--limit", "50", "--json", "number,title"]),
          call("gh", ["pr", "list", "--state", "all", "--limit", "50", "--json", "number,title,headRefName,state"]),
          call("git", ["worktree", "list", "--porcelain"]),
        ]);
        this.data = { issues: JSON.parse(issues), prs: JSON.parse(prs), trees: worktrees(trees) };
        this.root = (await call("git", ["rev-parse", "--show-toplevel"])).trim();
        this.note = null;
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.loading = false;
      cx.notify();
    });
  }

  // A worktree on the issue's branch with an agent told to read the issue.
  start(card, cx) {
    const { on, space } = props();
    if (this.starting) return;
    this.starting = card.number;
    cx.spawn(async (cx) => {
      try {
        const agent = (await knownAgents({ on })).find((a) => a.installed && (a.key === "claude" || a.key === "codex"));
        if (!agent) throw new Error("Neither Claude Code nor Codex is installed there.");
        const branch = issueBranch(card);
        close();
        openOverlay({ mod: "worktree", kind: "dialog", props: { space, folder: this.root, action: "new", branch, argv: [...agent.run, issuePrompt(card.number)] } });
      } catch (e) { this.note = String(e); this.starting = null; cx.notify(); }
    });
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
      .child(h_flex().gap(6)
        .when(Boolean(action), (el) => el.child(pill(`act-${c.number}`, ORANGE, action[0], action[1])))
        .child(pill(`web-${c.number}`, LILAC, c.pr ? `PR #${c.pr}` : "OPEN", () => this.web(c))));
  }

  render() {
    const t = theme();
    const cards = this.data ? board(this.data.issues, this.data.prs, this.data.trees, panes(), props().on) : [];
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
      }))));
  }
}
