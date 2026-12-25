// The LCARS frame: `side` is the elbow and crew list, `bar` is the top arm and alert,
// `git` is the strip over the Changes panel, `branches` its popup.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, props, run, theme, setAgentOrder } from "herdr";
import { crew, counts, duration } from "./model.js";
import { GitStrip } from "./git.js";
import { Branches } from "./branches.js";

const ORANGE = "#ff9900";
const GOLD = "#ffcc66";
const LILAC = "#cc99cc";
const BLUE = "#9999ff";
const INK = "#000000";
const LABEL = { blocked: "NEEDS YOU", done: "DONE", working: "WORKING", idle: "IDLE" };

// A helper has no pane: peek at it over the tab.
const jump = (a) => run(a.helper ? "terminal.peek" : "pane.focus", { terminal: a.address });
const pulse = (el) => el.loop("opacity", { from: 0.45, to: 1, period: 900 });

// A solid block that reads as a button.
const pill = (id, color, text, onClick) =>
  div().id(id).px(12).h(24).flex_none().rounded(12).bg(color).text_color(INK)
    .flex().items_center().cursor_pointer().hover((s) => s.opacity(0.8))
    .on_click(onClick).child(text);

export default class Lcars extends View {
  init(_props, cx) {
    if (props()?.role === "git") { this.git = new GitStrip(cx); return; }
    if (props()?.role === "branches") { this.popup = new Branches(cx); return; }
    // Only the durations change on their own; everything else redraws from live data.
    cx.timer.every(30000, (cx) => cx.notify());
  }

  render(cx) {
    if (this.git) return this.git.render(cx);
    if (this.popup) return this.popup.render();
    return props()?.role === "bar" ? this.bar() : this.side();
  }

  side() {
    const t = theme();
    const list = crew(agents(), terminals());
    setAgentOrder(list.filter((a) => !a.helper).map((a) => a.address));
    const now = Date.now();
    return v_flex().size_full().gap(4).text_size(14)
      .child(div().h(72).flex_none().rounded_tl(44).bg(ORANGE).text_color(INK)
        .flex().items_end().justify_end().px(10).pb(4).text_size(16).child(`CREW ${list.length}`))
      .child(v_flex().id("crew").flex_shrink(1).min_h(0).gap(4).overflow_y_scrollbar()
        .children(list.map((a) => this.member(t, a, now))))
      .when(list.length === 0, (el) => el.child(
        div().px(10).py(8).flex_none().text_color(GOLD).child("NO CREW ABOARD")))
      .child(div().flex_1().min_h(24).bg(LILAC))
      .child(div().id("new-tab").h(56).flex_none().rounded_bl(32).bg(BLUE).text_color(INK)
        .flex().items_end().justify_end().px(10).pb(6).cursor_pointer().hover((s) => s.opacity(0.8))
        .on_click(() => run("tab.new", {})).child("NEW TAB"));
  }

  member(t, a, now) {
    const color = t[a.status] ?? t.idle;
    const name = a.pane_name || (a.title || "").replace(/^[^\p{L}\p{N}~/[(]+/u, "") || a.name || a.template || a.program?.name || a.address;
    const row = v_flex().id(`crew-${a.address}`).flex_none().px(10).py(4).bg(color).text_color(INK)
      .cursor_pointer().hover((s) => s.opacity(0.8)).on_click(() => jump(a))
      .when(a.depth > 0, (el) => el.ml(Math.min(a.depth, 3) * 18).rounded_bl(14))
      .when(a.focused, (el) => el.border_l(10).border_color(t.foreground))
      .child(div().truncate().text_size(16).child(name.toUpperCase()))
      .child(h_flex().justify_between().gap(8).text_size(12)
        .child(div().truncate().child((a.helper ? `SUB-AGENT · ${a.program?.name ?? ""}` : `${a.space_name} · ${a.program?.name ?? a.app ?? ""}`).toUpperCase()))
        .child(div().flex_none().child(`${LABEL[a.status] ?? ""} ${duration(a.since, now)}`)));
    return a.status === "blocked" ? pulse(row) : row;
  }

  bar() {
    const t = theme();
    const list = crew(agents(), terminals());
    const n = counts(list);
    const first = list.find((a) => a.status === "blocked");
    const alert = first && pill("alert", t.blocked, `RED ALERT · ${n.blocked} NEED${n.blocked === 1 ? "S" : ""} YOU`, () => jump(first));
    return div().relative().size_full().text_size(14)
      // the top arm of the elbow, and its inner curve
      .child(h_flex().absolute().top(0).left(0).right(0).h(28).gap(4)
        .child(div().flex_1().h_full().bg(ORANGE))
        .child(div().w(160).h_full().bg(GOLD))
        .child(div().w(56).h_full().bg(LILAC).rounded_tr(14).rounded_br(14)))
      .child(div().absolute().top(28).left(0).w(24).h(24).bg(ORANGE)
        .child(div().size_full().rounded_tl(24).bg(t.canvas)))
      .child(h_flex().absolute().left(32).right(8).bottom(4).gap(8).items_center()
        .when(Boolean(alert), (el) => el.child(pulse(alert)))
        .child(div().flex_1())
        .child(div().flex_none().text_color(t.working).child(`WORKING ${n.working}`))
        .child(div().flex_none().text_color(t.done).child(`DONE ${n.done}`))
        .child(div().flex_none().text_color(t.idle).child(`IDLE ${n.idle}`))
        .child(pill("git-toggle", ORANGE, "GIT", () => run("layout.toggle", { id: "git" })))
        .child(div().flex_none().text_size(24).text_color(ORANGE).child("LCARS · HERDR")));
  }
}
