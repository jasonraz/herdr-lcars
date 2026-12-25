// The map: a card for each project, its agents side by side and their helpers beneath them.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, shared, props, theme } from "herdr";
import { crew } from "./model.js";
import { families } from "./sense.js";
import { demoCrew } from "./demo.js";
import { hideTop } from "./top.js";
import { frame, nameOf, jump, openReply, close } from "./ui.js";

export class StarMap {
  constructor(cx) {
    cx.timer.every(5000, (cx) => cx.notify());
  }

  body(t, a, size, demo, clashes) {
    const color = t[a.status] ?? t.idle, files = clashes[a.address];
    const el = v_flex().id(`body-${a.address}`).w(size > 20 ? 130 : 110).flex_none().items_center().cursor_pointer()
      .hover((s) => s.opacity(0.8))
      .on_click(() => { if (demo) return; close(); if (a.status === "blocked" && !a.helper) openReply(a); else jump(a); })
      .child(div().size(size).flex_none().rounded(size).bg(color)
        .border(a.focused || files ? 3 : 0).border_color(files ? t.blocked : t.foreground))
      .child(div().w_full().truncate().text_center().text_size(size > 20 ? 13 : 11).child(nameOf(a).toUpperCase()))
      .when(Boolean(files), (el) => el.child(div().text_size(10).text_color(t.blocked).child("⚠ SAME FILE")));
    return a.status === "blocked" ? el.loop("opacity", { from: 0.4, to: 1, period: 900 }) : el;
  }

  render() {
    const t = theme(), demo = shared("lcars.demo");
    const rows = demo ? demoCrew() : crew(agents(), terminals());
    const clashes = shared("lcars.sense")?.collisions ?? {};
    const cards = families(rows).map(([space, members]) =>
      v_flex().flex_grow(1).min_w(150).p(8).gap(6).rounded(10).border(1).border_color(t.border).bg(t.raised)
        .child(div().text_size(12).text_color(t.muted).child(String(space).toUpperCase()))
        .child(h_flex().flex_wrap().justify_center().items_start().gap(6).children(members.map(([lead, helpers]) =>
          v_flex().items_center().gap(4)
            .child(this.body(t, lead, 30, demo, clashes))
            .when(helpers.length > 0, (el) => el.child(h_flex().flex_wrap().justify_center().gap(4)
              .children(helpers.map((h) => this.body(t, h, 16, demo, clashes)))))))));
    return frame(`MAP · ${rows.length}${demo ? " · DEMO" : ""}`, v_flex().id("map").flex_1().min_h(0).overflow_y_scrollbar()
      .child(h_flex().flex_wrap().items_start().gap(8).children(cards)), [], props().role === "top" ? hideTop : close);
  }
}
