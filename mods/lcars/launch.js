// Start an agent with a task, in the focused folder.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { knownAgents, run, theme, props, checking } from "herdr";
import { ORANGE, GOLD, INK, frame, pill, close } from "./ui.js";

export class Launch {
  constructor(cx) {
    this.task = "";
    this.input = InputState.new({ placeholder: "What should it do? (optional)" });
    this.input.on("change", (_e, cx) => { this.task = this.input.value(); cx.notify(); });
    this.input.on("submit", () => this.start());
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

  start() {
    const agent = this.list?.find((a) => a.key === this.pick);
    if (!agent) return;
    const { cwd, space } = props(), task = this.task.trim();
    close();
    run("tab.new", { space, folder: cwd, argv: agent.run, ...(task ? { task } : {}) });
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
      .child(div().flex_1())
      .child(h_flex().flex_none().justify_end().child(pill("start", this.pick ? ORANGE : t.raised, "START", () => this.start()).text_color(INK))));
  }
}
