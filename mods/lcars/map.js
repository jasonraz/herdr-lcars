// The map: a card for each project, its agents side by side and their helpers beneath them.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, shared, props, theme, checking } from "herdr";
import { missingTools } from "./tools-check.js";
import { crew } from "./model.js";
import { families } from "./sense.js";
import { withSubagents } from "./subagents.js";
import { demoCrew } from "./demo.js";
import { hideTop } from "./top.js";
import { frame, nameOf, inOrder, jump, openReply, close } from "./ui.js";

// The circle and what moves around it: an arc spins while working, a halo beats when it needs you,
// a ring breathes when it's done. Idle sits still, and so does everything with motion off.
function lamp(status, color, size, dot) {
  const box = size + Math.round(size / 2), still = shared("lcars.still");
  const around = () => div().absolute().top(0).left(0).size(box).rounded(box);
  let halo = null;
  if (status === "working") {
    halo = svg("mods/lcars/arc.svg").absolute().top(0).left(0).size(box).text_color(color);
    if (!still) halo = halo.spin(1400);
  } else if (status === "blocked") {
    halo = around().bg(color).opacity(0.35);
    if (!still) halo = halo.loop("opacity", { from: 0.05, to: 0.6, period: 700 });
  } else if (status === "done") {
    halo = around().border(2).border_color(color).opacity(0.5);
    if (!still) halo = halo.loop("opacity", { from: 0.1, to: 0.8, period: 2800 });
  }
  return div().relative().size(box).flex_none().flex().items_center().justify_center()
    .when(Boolean(halo), (el) => el.child(halo))
    .child(dot);
}

export class StarMap {
  constructor(cx) {
    cx.timer.every(5000, (cx) => cx.notify());
    this.handle = cx.focus_handle();
    this.at = -1;
    if (!checking() && agents().length === 0) cx.spawn(async (cx) => { try { this.missing = await missingTools(); cx.notify(); } catch { /* shown without it */ } });
  }

  open(a, demo) {
    if (demo || !a) return;
    close();
    if (a.status === "blocked" && !a.helper) openReply(a); else jump(a);
  }

  // Arrows move, Enter opens. Only while the map itself has the keyboard.
  key(e, rows, demo, cx) {
    const step = { right: 1, down: 1, left: -1, up: -1 }[e.key];
    if (step) this.at = (Math.max(this.at, -step > 0 ? 0 : -1) + step + rows.length) % rows.length;
    else if (e.key === "enter") this.open(rows[this.at], demo);
    else if (e.key === "escape") this.at = -1;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  body(t, a, size, demo, clashes, chosen) {
    const color = t[a.status] ?? t.idle, files = clashes[a.address];
    return v_flex().id(`body-${a.address}`).w(size > 20 ? 130 : 110).flex_none().items_center().cursor_pointer()
      .hover((s) => s.opacity(0.8))
      .on_click(() => this.open(a, demo))
      .child(lamp(a.status, color, size, div().size(size).flex_none().rounded(size).bg(color)
        .border(a.focused || files || chosen ? 3 : 0).border_color(chosen ? t.accent : files ? t.blocked : t.foreground)))
      .child(div().w_full().truncate().text_center().text_size(size > 20 ? 13 : 11).child(nameOf(a).toUpperCase()))
      .when(Boolean(files), (el) => el.child(div().text_size(10).text_color(t.blocked).child("⚠ SAME FILE")));
  }

  render() {
    const t = theme(), demo = shared("lcars.demo");
    const spaces = families(inOrder(demo ? demoCrew() : crew(agents(), withSubagents(terminals()))));
    const rows = spaces.flatMap(([, members]) => members.flatMap(([lead, helpers]) => [lead, ...helpers]));
    const clashes = shared("lcars.sense")?.collisions ?? {};
    const chosen = rows[this.at]?.address;
    const cards = spaces.map(([space, members]) =>
      v_flex().flex_grow(1).min_w(150).p(8).gap(6).rounded(10).border(1).border_color(t.border)
        .child(div().text_size(12).text_color(t.muted).child(String(space).toUpperCase()))
        .child(h_flex().flex_wrap().justify_center().items_start().gap(6).children(members.map(([lead, helpers]) =>
          v_flex().items_center().gap(4)
            .child(this.body(t, lead, 30, demo, clashes, chosen === lead.address))
            // a line down to the helpers it launched
            .when(helpers.length > 0, (el) => el.child(div().w(2).h(8).flex_none().bg(t.muted)).child(h_flex().flex_wrap().justify_center().gap(4)
              .border_t_2().border_color(t.muted).pt(4)
              .children(helpers.map((h) => this.body(t, h, 16, demo, clashes, chosen === h.address)))))))));
    return frame(`MAP · ${rows.length}${demo ? " · DEMO" : ""}`, v_flex().id("map").flex_1().min_h(0).overflow_y_scrollbar()
      .track_focus(this.handle).on_key_down((e, cx) => this.key(e, rows, demo, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .when(rows.length === 0, (el) => el.child(v_flex().flex_none().p(16).gap(6)
        .child(div().text_size(18).child("WELCOME ABOARD"))
        .child(div().child("Press START to launch your first agent. BOARD works through GitHub issues; SETTINGS lists the rest."))
        .when(Boolean(this.missing?.length), (w) => w.child(div().text_color(t.blocked).child(`NOT FOUND: ${this.missing.join(", ")}`)))))
      .child(h_flex().flex_wrap().items_start().gap(8).children(cards)), [], props().role === "top" ? hideTop : close);
  }
}
