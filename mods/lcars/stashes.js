// Every stash: apply it, pop it or drop it.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, theme, checking } from "herdr";
import { call, trusted } from "./repo.js";
import { GOLD, LILAC, BLUE, frame, pill } from "./ui.js";

export class Stashes {
  constructor(cx) {
    if (!checking()) this.load(cx);
  }

  load(cx) {
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        await trusted(cwd, on);
        this.list = (await call("git", ["stash", "list", "--format=%gd%x09%H%x09%s"], cwd, on)).split("\n").filter(Boolean)
          .map((l) => { const [ref, hash, ...subject] = l.split("\t"); return { ref, hash, subject: subject.join("\t") }; });
      } catch (e) { this.note = String(e).slice(0, 300); }
      cx.notify();
    });
  }

  // The list may have moved since it was drawn: act only if the name still holds the same commit.
  act(verb, entry, cx) {
    if (this.busy) return;
    if (verb === "drop" && this.armed !== entry.hash) {
      this.armed = entry.hash;
      this.note = "DROPPING CANNOT BE UNDONE. PRESS DROP AGAIN.";
      return cx.notify();
    }
    const { cwd, on } = props();
    this.busy = true;
    this.note = null;
    cx.spawn(async (cx) => {
      try {
        const now = (await call("git", ["rev-parse", entry.ref], cwd, on)).trim();
        if (now !== entry.hash) throw new Error("The stash list changed. Look again.");
        await call("git", ["stash", verb, entry.ref], cwd, on);
        this.note = `${verb.toUpperCase()} COMPLETE`;
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.busy = false;
      this.armed = null;
      this.load(cx);
    });
  }

  render() {
    const t = theme();
    return frame("STASHES", v_flex().flex_1().min_h(0).gap(6)
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .when(this.list?.length === 0, (el) => el.child(div().text_color(t.muted).child("NOTHING STASHED")))
      .child(v_flex().id("stashes").flex_1().min_h(0).gap(4).overflow_y_scrollbar().children((this.list ?? []).map((s, i) =>
        h_flex().id(`stash-${i}`).h(28).flex_none().px(10).gap(6).rounded(14).items_center().bg(t.raised)
          .child(div().flex_1().min_w(0).truncate().child(s.subject))
          .child(pill(`apply-${i}`, GOLD, "APPLY", (_e, cx) => this.act("apply", s, cx)))
          .child(pill(`pop-${i}`, BLUE, "POP", (_e, cx) => this.act("pop", s, cx)))
          .child(pill(`drop-${i}`, this.armed === s.hash ? t.blocked : LILAC, "DROP", (_e, cx) => this.act("drop", s, cx)))))));
  }
}
