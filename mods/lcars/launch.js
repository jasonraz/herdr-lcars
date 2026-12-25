// Start an agent with a task, in the focused folder.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { knownAgents, run, shared, setShared, theme, props, home, checking } from "herdr";
import { draft, keepDraft } from "./drafts.js";
import { atLimit } from "./background.js";
import { call, trusted } from "./repo.js";
import { worktreePath } from "./pilot.js";
import { slug } from "./logic.js";
import { ORANGE, GOLD, INK, frame, pill, close } from "./ui.js";

export class Launch {
  constructor(cx) {
    this.task = draft("launch");
    this.input = InputState.new({ value: this.task, placeholder: "What should it do? (optional)" });
    this.input.on("change", (_e, cx) => { this.task = this.input.value(); keepDraft("launch", this.task); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.start(cx));
    this.branch = "";
    this.branchInput = InputState.new({ placeholder: "Branch name (from the task if empty)" });
    this.branchInput.on("change", () => { this.branch = this.branchInput.value(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (checking()) return;
    const { on } = props();
    cx.spawn(async (cx) => {
      try { this.list = (await knownAgents({ on })).filter((a) => a.installed); }
      catch (e) { this.note = String(e); this.list = []; }
      this.pick = this.list[0]?.key;
      cx.notify();
    });
  }

  start(cx) {
    const agent = this.list?.find((a) => a.key === this.pick);
    if (!agent || this.busy) return;
    const { cwd, space, on } = props(), task = this.task.trim();
    if (atLimit()) { this.note = "The limit of agents at once is reached (Settings)."; return cx.notify(); }
    const open = (folder) => { keepDraft("launch", ""); close(); run("tab.new", { space, folder, argv: agent.run, ...(task ? { task } : {}) }); };
    if (!this.tree) return open(cwd);
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        if (on) throw new Error("Worktrees are made on this computer only.");
        const repo = await trusted(cwd, on);
        const branch = this.branch.trim() || `task/${slug(task)}`;
        if (branch.startsWith("-")) throw new Error("A branch name cannot start with a dash.");
        const path = worktreePath(home(), repo.name, branch);
        const base = (await call("git", ["rev-parse", "HEAD"], repo.root)).trim();
        // handed to the top bar, so closing this dialog does not lose the agent
        setShared("lcars.launches", [...(shared("lcars.launches") ?? []), { dir: repo.dir, path, branch, base, space, argv: agent.run, task }]);
        keepDraft("launch", "");
        close();
      } catch (e) { this.note = String(e).slice(0, 300); this.busy = false; cx.notify(); }
    });
  }

  render() {
    const t = theme();
    return frame("START AN AGENT", v_flex().flex_1().min_h(0).gap(10)
      .child(div().flex_none().text_color(t.muted).child(`IN ${props().cwd ?? "THE CURRENT SPACE"}`))
      .child(h_flex().flex_none().flex_wrap().gap(6).children((this.list ?? []).map((a) =>
        pill(`agent-${a.key}`, a.key === this.pick ? GOLD : t.raised, a.name, (_e, cx) => { this.pick = a.key; cx.notify(); })
          .when(a.key !== this.pick, (el) => el.text_color(t.foreground)))))
      .when(!this.list, (el) => el.child(div().text_color(t.muted).child("LOOKING FOR AGENTS…")))
      .when(Boolean(this.note), (el) => el.child(div().text_color(t.blocked).child(this.note)))
      .child(Input.new(this.input).h(34).px(10).rounded(9).border(1).border_color(ORANGE))
      .child(h_flex().flex_none().flex_wrap().gap(6).children((shared("lcars.instructions") ?? []).map((saved, i) =>
        h_flex().id(`ins-${i}`).h(24).px(10).gap(8).rounded(12).bg(t.raised).items_center()
          .child(div().id(`ins-use-${i}`).max_w(300).truncate().cursor_pointer().child(saved)
            .on_click((_e, cx) => { this.input.set_value(saved); this.task = saved; keepDraft("launch", saved); cx.notify(); }))
          .child(div().id(`ins-drop-${i}`).cursor_pointer().text_color(t.muted).child("×")
            .on_click(() => setShared("lcars.instructions", shared("lcars.instructions").filter((s) => s !== saved))))))
        .child(pill("ins-save", GOLD, "SAVE INSTRUCTION", () => {
          const text = this.task.trim(), list = shared("lcars.instructions") ?? [];
          if (text && !list.includes(text)) setShared("lcars.instructions", [...list, text].slice(-12));
        })))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(pill("tree", this.tree ? GOLD : t.raised, this.tree ? "✓ NEW WORKTREE" : "NEW WORKTREE", (_e, cx) => { this.tree = !this.tree; cx.notify(); })
          .when(!this.tree, (el) => el.text_color(t.foreground))))
      .when(Boolean(this.tree), (el) => el.child(Input.new(this.branchInput).h(34).px(10).rounded(9).border(1).border_color(ORANGE)))
      .child(div().flex_1())
      .child(h_flex().flex_none().justify_end().child(pill("start", this.pick ? ORANGE : t.raised, "START", (_e, cx) => this.start(cx)).text_color(INK))));
  }
}
