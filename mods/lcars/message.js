// One text to one or several agents. One that waits for an answer can't be sent any:
// text could approve something, and hc refuses it too.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, hc, theme, shared, setShared } from "herdr";
import { crew } from "./model.js";
import { draft, keepDraft } from "./drafts.js";
import { inOrder, ORANGE, GOLD, INK, frame, pill, nameOf, close } from "./ui.js";

export class Message {
  constructor(cx) {
    this.to = new Set();
    this.text = draft("message");
    this.input = InputState.new({ value: this.text, placeholder: "Message to the selected agents" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); keepDraft("message", this.text); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  keep(list, cx) {
    setShared("lcars.saved", list.slice(-12));
    cx.notify();
  }

  send(cx) {
    const text = this.text.trim();
    const targets = agents().filter((a) => this.to.has(a.address) && a.status !== "blocked");
    if (this.busy || !text || !targets.length) return;
    this.busy = true;
    this.note = null;
    cx.spawn(async (cx) => {
      const failed = [];
      await Promise.all(targets.map(async (a) => {
        try {
          const r = await hc(["send", "--", a.address, text]);
          if (r.code !== 0) failed.push(`${nameOf(a)}: ${(r.stderr || r.stdout).trim()}`);
          else this.to.delete(a.address);
        } catch (e) { failed.push(`${nameOf(a)}: ${e}`); }
      }));
      this.busy = false;
      if (!failed.length) { keepDraft("message", ""); return close(); }
      this.note = failed.join(" · ").slice(0, 400);
      cx.notify();
    });
    cx.notify();
  }

  render() {
    const t = theme(), list = inOrder(crew(agents()));
    const count = list.filter((a) => this.to.has(a.address) && a.status !== "blocked").length;
    return frame("MESSAGE", v_flex().flex_1().min_h(0).gap(8)
      .child(v_flex().id("to").flex_1().min_h(0).gap(3).overflow_y_scrollbar().children(list.map((a) => {
        const blocked = a.status === "blocked", on = this.to.has(a.address) && !blocked;
        return h_flex().id(`to-${a.address}`).h(26).flex_none().px(12).gap(8).rounded(13).items_center()
          .bg(on ? GOLD : t.raised).text_color(on ? INK : blocked ? t.dim : t.foreground)
          .when(!blocked, (el) => el.cursor_pointer().on_click((_e, cx) => {
            if (!this.to.delete(a.address)) this.to.add(a.address);
            cx.notify();
          }))
          .child(div().flex_1().min_w(0).truncate().child(`${nameOf(a)} · ${a.space_name}`))
          .child(div().flex_none().text_size(12).child(blocked ? "WAITING FOR AN ANSWER" : (a.status ?? "").toUpperCase()));
      })))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).text_size(12).child(this.note)))
      .child(h_flex().flex_none().flex_wrap().gap(6).children((shared("lcars.saved") ?? []).map((saved, i) =>
        h_flex().id(`saved-${i}`).h(24).px(10).gap(8).rounded(12).bg(t.raised).items_center()
          .child(div().id(`use-${i}`).max_w(260).truncate().cursor_pointer().child(saved)
            .on_click((_e, cx) => { this.input.set_value(saved); this.text = saved; cx.notify(); }))
          .child(div().id(`drop-${i}`).cursor_pointer().text_color(t.muted).child("×")
            .on_click((_e, cx) => this.keep(shared("lcars.saved").filter((s) => s !== saved), cx)))))
        .child(pill("save", GOLD, "SAVE TEXT", (_e, cx) => {
          const text = this.text.trim(), list = shared("lcars.saved") ?? [];
          if (text && !list.includes(text)) this.keep([...list, text], cx);
        })))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).child(Input.new(this.input).h(34).px(10).rounded(9).border(1).border_color(ORANGE)))
        .child(pill("send", count && this.text.trim() && !this.busy ? ORANGE : t.raised,
          this.busy ? "SENDING…" : `SEND ${count || ""}`, (_e, cx) => this.send(cx)))));
  }
}
