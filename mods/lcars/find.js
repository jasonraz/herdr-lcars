// Find anything: agents, this repo's branches and the LCARS views.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, terminals, exec, run, shared, props, theme, checking } from "herdr";
import { crew } from "./model.js";
import { matches } from "./logic.js";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";
import { inOrder, ORANGE, frame, nameOf, jump, close, openView, location } from "./ui.js";

export class Find {
  constructor(cx) {
    this.query = "";
    this.branches = [];
    this.files = [];
    this.issues = [];
    this.input = InputState.new({ placeholder: "Agent, branch or view" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.items()[0]?.go(cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (checking()) return;
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        const id = await exec("git", IDENTIFY, { cwd, on });
        if (id.code !== 0 || !isTrusted(shared("lcars.trusted"), on, repoId(id.stdout))) return;
        this.dir = repoId(id.stdout);
        const r = await exec("git", ["for-each-ref", "refs/heads", "--format=%(refname:short)"], { cwd, on });
        this.branches = r.stdout.split("\n").filter(Boolean);
        this.root = (await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on })).stdout.trim();
        const ls = await exec("git", ["-c", "core.fsmonitor=false", "ls-files", "-z"], { cwd: this.root, on });
        this.files = ls.stdout.split("\0").filter(Boolean).slice(0, 5000);
        cx.notify();
        const gh = await exec("gh", ["issue", "list", "--limit", "100", "--json", "number,title"], { cwd, on, timeout: 30000 });
        if (gh.code === 0) this.issues = JSON.parse(gh.stdout);
        cx.notify();
      } catch { /* not a repository */ }
    });
  }

  items() {
    const at = props();
    const view = (role, size) => () => { close(); openView(role, { ...location(), dir: this.dir, cwd: this.root ?? location().cwd }, size); };
    return matches([
      ...inOrder(crew(agents(), terminals())).map((a) => ({ kind: "AGENT", text: `${nameOf(a)} · ${a.space_name ?? ""}`, go: () => { close(); jump(a); } })),
      // Switching goes through the branch list, which shows its warnings.
      ...this.branches.map((b) => ({ kind: "BRANCH", text: b, go: () => { close(); openView("branches", { cwd: at.cwd, on: at.on }, { width: 320, height: 380 }); } })),
      // only once something is typed, or they bury the rest
      ...(this.query.trim() ? [
        ...this.issues.map((i) => ({ kind: "ISSUE", text: `#${i.number} ${i.title}`, go: () => { close(); exec("gh", ["issue", "view", String(i.number), "--web"], { cwd: at.cwd, on: at.on }); } })),
        ...(at.on ? [] : this.files).map((f) => ({ kind: "FILE", text: f, go: () => { close(); run("terminal.open", { folder: this.root, place: "tab", argv: ["sh", "-lc", 'exec ${VISUAL:-${EDITOR:-less}} "$1"', "sh", `./${f}`] }); } })),
      ] : []),
      { kind: "VIEW", text: "Commit history", go: view("commits", { width: 0.7, height: 0.8 }) },
      { kind: "VIEW", text: "Worktrees", go: view("trees", { width: 0.65, height: 0.75 }) },
      { kind: "VIEW", text: "Wall of screens", go: view("wall", { width: 0.92, height: 0.9 }) },
      { kind: "VIEW", text: "Issue board", go: view("board", { width: 0.92, height: 0.85 }) },
      { kind: "VIEW", text: "Timeline and log", go: view("timeline", { width: 0.75, height: 0.8 }) },
      { kind: "VIEW", text: "Message agents", go: view("message", { width: 0.45, height: 0.7 }) },
      { kind: "VIEW", text: "Start an agent", go: view("launch", { width: 0.45, height: 0.45 }) },
      { kind: "VIEW", text: "Map", go: view("map", { width: 0.92, height: 0.9 }) },
      { kind: "VIEW", text: "Pull request and review inbox", go: view("prs", { width: 0.6, height: 0.85 }) },
      { kind: "VIEW", text: "Stashes", go: view("stashes", { width: 0.45, height: 0.5 }) },
      { kind: "VIEW", text: "Merge conflicts", go: view("merge", { width: 0.8, height: 0.85 }) },
      { kind: "VIEW", text: "Settings and help", go: view("settings", { width: 0.5, height: 0.65 }) },
      { kind: "VIEW", text: "New tab", go: () => { close(); run("tab.new", {}); } },
    ], this.query);
  }

  render() {
    const t = theme();
    return frame("FIND", v_flex().flex_1().min_h(0).gap(8)
      .child(Input.new(this.input).h(34).px(10).rounded(9).border(1).border_color(ORANGE))
      .child(v_flex().id("found").flex_1().min_h(0).gap(3).overflow_y_scrollbar().children(this.items().slice(0, 60).map((i, n) =>
        h_flex().id(`found-${n}`).h(26).flex_none().px(12).gap(10).rounded(13).items_center().bg(n ? t.raised : t.selected)
          .cursor_pointer().hover((s) => s.bg(t.selected)).on_click((_e, cx) => i.go(cx))
          .child(div().w(60).flex_none().text_size(12).text_color(t.muted).child(i.kind))
          .child(div().flex_1().min_w(0).truncate().child(i.text))))));
  }
}
