// Every agent's screen side by side, those waiting for you first. Reads only while open.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, hc, theme, settings, shared, props, checking } from "herdr";
import { hideTop } from "./top.js";
import { crew } from "./model.js";
import { tail } from "./logic.js";
import { INK, frame, nameOf, inOrder, jump, openReply, close } from "./ui.js";

export class Wall {
  constructor(cx) {
    this.screens = {};
    if (checking()) return;
    this.read(cx);
    cx.timer.every(3000, (cx) => this.read(cx));
  }

  read(cx) {
    // docked, it reads only while it is the panel on show
    if (this.reading || (props().role === "top" && shared("lcars.top") !== "wall")) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      await Promise.all(crew(agents(), terminals()).map(async (a) => {
        try {
          const r = await hc(["read", a.address]);
          if (r.code === 0) this.screens[a.address] = tail(r.stdout, 14);
        } catch { /* a terminal that just ended: its last screen stays */ }
      }));
      this.reading = false;
      cx.notify();
    });
  }

  render() {
    const t = theme(), list = inOrder(crew(agents(), terminals())), docked = props().role === "top";
    return frame(`WALL · ${list.length}`, v_flex().id("wall").flex_1().min_h(0).overflow_y_scrollbar()
      .child(h_flex().flex_wrap().gap(8).children(list.map((a) => {
        const color = t[a.status] ?? t.idle;
        return v_flex().id(`tile-${a.address}`).w(docked ? 320 : 420).h(docked ? 150 : 230).flex_none().border(2).border_color(color).rounded(10)
          .overflow_hidden().cursor_pointer().hover((s) => s.opacity(0.85))
          .on_click(() => { close(); if (a.status === "blocked" && !a.helper) openReply(a); else jump(a); })
          .child(div().h(22).flex_none().px(8).flex().items_center().bg(color).text_color(INK).truncate()
            .child(`${nameOf(a).toUpperCase()} · ${(a.status ?? "").toUpperCase()}`))
          .child(v_flex().flex_1().min_h(0).justify_end().px(6).pb(4).overflow_hidden()
            .font_family(settings().font_family ?? "JetBrains Mono").text_size(10).text_color(t.foreground)
            .children((this.screens[a.address] ?? ["…"]).map((line) => div().flex_none().truncate().child(line))));
      }))), [], docked ? hideTop : close);
  }
}
