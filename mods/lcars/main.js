// The LCARS frame: `side` is the elbow and crew list, `bar` the top arm and alert.
// Every other role is a view of its own, each in its file.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, props, run, theme, shared, setShared, setAgentOrder, nextCommand, checking } from "herdr";
import { tick, watchFinish, sense } from "./background.js";
import { StarMap } from "./map.js";
import { Settings } from "./settings.js";
import { Top, showTop } from "./top.js";
import { demoCrew } from "./demo.js";
import { crew, counts, duration } from "./model.js";
import { ORANGE, GOLD, LILAC, BLUE, INK, applyLook, pill, jump, nameOf, location, openView, openReply } from "./ui.js";
import { GitStrip } from "./git.js";
import { Branches } from "./branches.js";
import { ReplyBar } from "./reply.js";
import { Wall } from "./wall.js";
import { Message } from "./message.js";
import { Launch } from "./launch.js";
import { Issues } from "./issues.js";
import { History, recordNow } from "./history.js";
import { Find } from "./find.js";
import { Tools } from "./tools.js";
import { Stashes } from "./stashes.js";
import { Merge } from "./merge.js";
import { Pulls } from "./prs.js";
import { sharedCheckout } from "./logic.js";

const VIEWS = { git: GitStrip, branches: Branches, replybar: ReplyBar, wall: Wall, message: Message, launch: Launch, board: Issues, timeline: History, find: Find, tools: Tools, stashes: Stashes, merge: Merge, prs: Pulls, map: StarMap, settings: Settings, top: Top };
const LABEL = { blocked: "NEEDS YOU", done: "DONE", working: "WORKING", idle: "IDLE" };

const pulse = (el) => el.loop("opacity", { from: 0.45, to: 1, period: 900 });
const answer = (a) => (a.status === "blocked" && !a.helper ? openReply(a) : jump(a));

// The bar's buttons, also reachable from keys and the command palette.
const OPEN = {
  wall: () => showTop("wall"),
  board: () => openView("board", location(), { width: 0.92, height: 0.85 }),
  timeline: () => openView("timeline", {}, { width: 0.75, height: 0.8 }),
  message: () => openView("message", {}, { width: 0.45, height: 0.7 }),
  start: () => openView("launch", location(), { width: 0.45, height: 0.45 }),
  find: () => openView("find", location(), { width: 0.45, height: 0.6 }),
  git: () => run("layout.toggle", { id: "git" }),
  crew: () => run("layout.toggle", { id: "side" }),
  map: () => showTop("map"),
  settings: () => openView("settings", {}, { width: 0.5, height: 0.65 }),
  prs: () => openView("prs", location(), { width: 0.6, height: 0.85 }),
  inbox: () => openView("prs", { ...location(), tab: "inbox" }, { width: 0.6, height: 0.85 }),
  stashes: () => openView("stashes", location(), { width: 0.45, height: 0.5 }),
  conflicts: () => openView("merge", location(), { width: 0.8, height: 0.85 }),
  reply: () => { const a = crew(agents()).find((x) => x.status === "blocked"); if (a) openReply(a); },
};

export default class Lcars extends View {
  init(_props, cx) {
    const role = props()?.role;
    if (VIEWS[role]) { this.view = new VIEWS[role](cx); return; }
    // Only the durations change on their own; everything else redraws from live data.
    cx.timer.every(30000, (cx) => cx.notify());
    if (role !== "bar" || checking()) return;
    // The bar is always on screen, so it keeps the history and answers the commands.
    cx.timer.every(5000, () => { recordNow(); watchFinish(); tick(); });
    cx.timer.every(20000, () => sense());
    cx.spawn(async () => { for (;;) OPEN[await nextCommand()]?.(); });
  }

  render(cx) {
    applyLook();
    if (this.view) return this.view.render(cx);
    return props()?.role === "bar" ? this.bar() : this.side();
  }

  side() {
    const t = theme(), demo = shared("lcars.demo");
    const list = demo ? demoCrew() : crew(agents(), terminals());
    if (!demo) setAgentOrder(list.filter((a) => !a.helper).map((a) => a.address));
    const now = Date.now();
    const seen = shared("lcars.looked") ?? 0;
    const events = (shared("lcars.history")?.events ?? []).filter((e) => e.at > seen);
    // worth a card only once you've been gone a while and something ended or asked for you
    const away = seen && now - seen > 900000 ? events.filter((e) => e.status === "idle" || e.status === "blocked") : [];
    const selected = list.find((a) => a.focused);
    const clashing = sharedCheckout(list, panes());
    return v_flex().size_full().gap(4).text_size(14)
      .child(div().h(72).flex_none().rounded_tl(44).bg(ORANGE).text_color(INK)
        .flex().items_end().justify_end().px(10).pb(4).text_size(16).child(`CREW ${list.length}`))
      .child(v_flex().id("crew").flex_shrink(1).min_h(0).gap(4).overflow_y_scrollbar()
        .children(list.map((a) => this.member(t, a, now, clashing.has(a.address)))))
      .when(list.length === 0, (el) => el.child(
        div().px(10).py(8).flex_none().text_color(GOLD).child("NO CREW ABOARD")))
      .when(away.length > 0 || !seen, (el) => el.child(v_flex().id("away").flex_none().p(8).gap(2).bg(GOLD).text_color(INK).text_size(12).cursor_pointer()
        .on_click(() => setShared("lcars.looked", Date.now()))
        .child(div().text_size(14).child(seen ? "WHILE YOU WERE AWAY" : "WELCOME ABOARD"))
        .child(div().child(seen ? `${away.filter((e) => e.status === "idle").length} FINISHED · ${away.filter((e) => e.status === "blocked").length} ASKED FOR YOU` : "PRESS TO START COUNTING"))))
      .child(div().flex_1().min_h(24).bg(LILAC))
      .when(Boolean(selected), (el) => el.child(this.selected(t, selected, now)))
      .child(div().id("new-tab").h(56).flex_none().rounded_bl(32).bg(BLUE).text_color(INK)
        .flex().items_end().justify_end().px(10).pb(6).cursor_pointer().hover((s) => s.opacity(0.8))
        .on_click(() => run("tab.new", {})).child("NEW TAB"));
  }

  // What's known about the focused agent.
  selected(t, a, now) {
    const sense = shared("lcars.sense") ?? {};
    const pane = panes().find((p) => p.terminal === a.address);
    const files = sense.collisions?.[a.address] ?? [];
    const result = Object.entries(shared("lcars.results") ?? {}).find(([root]) => pane?.cwd === root || pane?.cwd?.startsWith(`${root}/`))?.[1];
    const line = (text, color) => div().flex_none().truncate().text_color(color ?? t.foreground).child(text);
    return v_flex().flex_none().p(8).gap(2).border(2).border_color(LILAC).text_size(12)
      .child(line(nameOf(a).toUpperCase(), GOLD))
      .when(Boolean(pane?.cwd), (el) => el.child(line(pane.cwd.split("/").slice(-2).join("/"))))
      .when(Boolean(sense.branches?.[a.address]), (el) => el.child(line(`BRANCH ${sense.branches[a.address]}`)))
      .child(line(`${LABEL[a.status] ?? ""} ${duration(a.since, now)}`))
      .when(Boolean(sense.context?.[a.address]), (el) => el.child(line(`CONTEXT ${Math.round(sense.context[a.address] / 1000)}K TOKENS`)))
      .children(files.slice(0, 3).map((f) => line(`⚠ ALSO EDITED: ${f}`, t.blocked)))
      .when(Boolean(result), (el) => el.child(line(`CHECKS ${result.ok ? "PASSED" : "FAILED"} ${duration(result.at, now)} AGO`, result.ok ? t.working : t.blocked)));
  }

  member(t, a, now, clashing) {
    const sense = shared("lcars.sense") ?? {}, tokens = sense.context?.[a.address], files = sense.collisions?.[a.address];
    const cwd = panes().find((p) => p.terminal === a.address)?.cwd;
    const result = Object.entries(shared("lcars.results") ?? {}).find(([root]) => cwd === root || cwd?.startsWith(`${root}/`))?.[1];
    const notes = [files && `⚠ SAME FILE AS ANOTHER (${files.length})`, clashing && "⚠ SHARED CHECKOUT",
      result && !result.ok && "✗ CHECKS FAILED", tokens > 150000 && `CONTEXT ${Math.round(tokens / 1000)}K`].filter(Boolean);
    const color = t[a.status] ?? t.idle;
    const row = v_flex().id(`crew-${a.address}`).flex_none().px(10).py(4).bg(color).text_color(INK)
      .cursor_pointer().hover((s) => s.opacity(0.8)).on_click(() => { if (!shared("lcars.demo")) answer(a); })
      .when(a.depth > 0, (el) => el.ml(Math.min(a.depth, 3) * 18).rounded_bl(14))
      .when(a.focused, (el) => el.border_l(10).border_color(t.foreground))
      .child(div().truncate().text_size(16).child(nameOf(a).toUpperCase()))
      .child(h_flex().justify_between().gap(8).text_size(12)
        .child(div().truncate().child((a.helper ? `SUB-AGENT · ${a.program?.name ?? ""}` : `${a.space_name} · ${a.program?.name ?? a.app ?? ""}`).toUpperCase()))
        .child(div().flex_none().child(`${LABEL[a.status] ?? ""} ${duration(a.since, now)}`)))
      .children(notes.map((n) => div().text_size(12).truncate().child(n)));
    return a.status === "blocked" ? pulse(row) : row;
  }

  bar() {
    const t = theme();
    const list = shared("lcars.demo") ? demoCrew() : crew(agents(), terminals());
    const n = counts(list);
    const first = list.find((a) => a.status === "blocked");
    const alert = first && pill("alert", t.blocked, `RED ALERT · ${n.blocked} NEED${n.blocked === 1 ? "S" : ""} YOU`, () => { if (!shared("lcars.demo")) answer(first); });
    const button = (id, color) => pill(`open-${id}`, color, id.toUpperCase(), OPEN[id]);
    return div().relative().size_full().text_size(14)
      // the top arm of the elbow, and its inner curve
      .child(h_flex().absolute().top(0).left(0).right(0).h(28).gap(4)
        .child(div().flex_1().h_full().bg(ORANGE))
        .child(div().w(160).h_full().bg(GOLD))
        .child(div().w(56).h_full().bg(LILAC).rounded_tr(14).rounded_br(14)))
      .child(div().absolute().top(28).left(0).w(24).h(24).bg(ORANGE)
        .child(div().size_full().rounded_tl(24).bg(t.canvas)))
      .child(h_flex().absolute().left(32).right(8).bottom(4).gap(6).items_center()
        .when(Boolean(alert), (el) => el.child(pulse(alert)))
        .child(button("find", ORANGE))
        .child(button("start", GOLD))
        .child(button("message", LILAC))
        .child(button("wall", BLUE))
        .child(button("map", ORANGE))
        .child(button("board", GOLD))
        .child(button("prs", BLUE))
        .child(button("timeline", LILAC))
        .child(button("crew", GOLD))
        .child(button("git", ORANGE))
        .child(button("settings", LILAC))
        .child(div().flex_1().min_w(0))
        .child(div().flex_none().text_color(t.working).child(`WORKING ${n.working}`))
        .child(div().flex_none().text_color(t.done).child(`DONE ${n.done}`))
        .child(div().flex_none().text_color(t.idle).child(`IDLE ${n.idle}`))
        .child(div().flex_none().text_size(24).text_color(ORANGE).child("LCARS")));
  }
}
