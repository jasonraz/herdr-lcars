// The LCARS frame: `side` is the elbow and crew list, `bar` the top arm and alert.
// Every other role is a view of its own, each in its file.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, spaces, focused, props, run, theme, shared, setShared, setAgentOrder, nextCommand, checking } from "herdr";
import { tick, watchFinish, sense } from "./background.js";
import { StarMap } from "./map.js";
import { Settings } from "./settings.js";
import { Commits } from "./commits.js";
import { Worktrees } from "./worktrees.js";
import { trusted } from "./repo.js";
import { Top, showTop } from "./top.js";
import { demoCrew } from "./demo.js";
import { withSubagents, readSubagents, watchSubagents } from "./subagents.js";
import { crew, counts, duration, sortCrew, moved } from "./model.js";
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

const VIEWS = { git: GitStrip, branches: Branches, replybar: ReplyBar, wall: Wall, message: Message, launch: Launch, board: Issues, timeline: History, find: Find, tools: Tools, stashes: Stashes, merge: Merge, prs: Pulls, map: StarMap, settings: Settings, top: Top, commits: Commits, trees: Worktrees };
const LABEL = { blocked: "NEEDS YOU", done: "DONE", working: "WORKING", idle: "IDLE" };

const SORTS = [["urgent", "URGENT"], ["recent", "LAST USED"], ["project", "PROJECT"], ["name", "NAME"], ["time", "LONGEST"], ["context", "CONTEXT"], ["mine", "MY ORDER"]];
const pulse = (el) => shared("lcars.still") ? el : el.loop("opacity", { from: 0.45, to: 1, period: 900 });
const answer = (a) => (a.status === "blocked" && !a.helper ? openReply(a) : jump(a));

function rightColumn(show) {
  run("layout.hide", { id: show === "files" ? "git" : "files" });
  run("layout.show", { id: show });
  setShared("lcars.files", show === "files");
}

// Views that need the repository's own folder and name.
function inRepo(role, size, cx) {
  cx.spawn(async () => {
    const at = location();
    try {
      const repo = await trusted(at.cwd, at.on);
      openView(role, { ...at, cwd: repo.root, dir: repo.dir }, size);
    } catch { openView(role, at, size); }
  });
}

// The bar's buttons, also reachable from keys and the command palette.
const OPEN = {
  wall: () => showTop("wall"),
  board: () => openView("board", location(), { width: 0.92, height: 0.85 }),
  timeline: () => openView("timeline", {}, { width: 0.75, height: 0.8 }),
  message: () => openView("message", {}, { width: 0.45, height: 0.7 }),
  start: () => openView("launch", location(), { width: 0.45, height: 0.45 }),
  find: () => openView("find", location(), { width: 0.45, height: 0.6 }),
  // Files and Git share the right-hand column: showing one puts the other away.
  files: () => rightColumn(shared("lcars.files") ? "git" : "files"),
  git: () => (shared("lcars.files") ? rightColumn("git") : run("layout.toggle", { id: "git" })),
  crew: () => run("layout.toggle", { id: "side" }),
  map: () => showTop("map"),
  settings: () => openView("settings", {}, { width: 0.5, height: 0.75 }),
  commits: (cx) => inRepo("commits", { width: 0.7, height: 0.8 }, cx),
  trees: (cx) => inRepo("trees", { width: 0.65, height: 0.75 }, cx),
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
    cx.spawn(async () => watchSubagents());
    // a subagent whose stop never arrived only leaves when read again
    cx.timer.every(30000, () => readSubagents());
    // When you last had each terminal focused, for the LAST USED sort. Written only when focus moves.
    cx.timer.every(1000, () => {
      const now = focused()?.terminal;
      if (now && now !== this.had) setShared("lcars.used", { ...shared("lcars.used"), [(this.had = now)]: Date.now() });
    });
    cx.spawn(async (cx) => { for (;;) OPEN[await nextCommand()]?.(cx); });
  }

  render(cx) {
    applyLook();
    if (this.view) return this.view.render(cx);
    return props()?.role === "bar" ? this.bar() : this.side();
  }

  side() {
    const t = theme(), demo = shared("lcars.demo");
    const keys = shared("lcars.sort") ?? ["urgent"];
    const list = demo ? demoCrew() : sortCrew(crew(agents(), withSubagents(terminals())), keys,
      { order: shared("lcars.order"), context: shared("lcars.sense")?.context, lastUsed: shared("lcars.used"), name: nameOf });
    const leads = list.filter((a) => !a.depth).map((a) => a.address);
    let lead = null;
    if (!demo) setAgentOrder(list.filter((a) => !a.helper).map((a) => a.address));
    const now = Date.now();
    const seen = shared("lcars.looked") ?? 0;
    const events = (shared("lcars.history")?.events ?? []).filter((e) => e.at > seen);
    // worth a card only once you've been gone a while and something ended or asked for you
    const away = seen && now - seen > 900000 ? events.filter((e) => e.status === "idle" || e.status === "blocked") : [];
    const selected = list.find((a) => a.focused);
    const clashing = sharedCheckout(list, panes());
    const shells = this.shells(t, list);
    return v_flex().size_full().gap(4).text_size(14)
      .child(div().h(72).flex_none().rounded_tl(44).bg(ORANGE).text_color(INK)
        .flex().items_end().justify_end().px(10).pb(4).text_size(16).child(`CREW ${list.length}`))
      .child(div().id("sort").h(22).flex_none().px(10).flex().items_center().justify_end().bg(LILAC).text_color(INK).text_size(12)
        .cursor_pointer().hover((s) => s.opacity(0.8)).on_click((_e, cx) => { this.sorting = !this.sorting; cx.notify(); })
        .child(div().truncate().child(`SORT: ${keys.map((k) => SORTS.find(([id]) => id === k)?.[1]).join(" › ")}`)))
      .when(Boolean(this.sorting), (el) => el.child(h_flex().flex_none().flex_wrap().gap(4).children(SORTS.map(([id, label]) => {
        const at = keys.indexOf(id);
        return pill(`sort-${id}`, at < 0 ? t.raised : GOLD, at >= 0 && keys.length > 1 ? `${at + 1} ${label}` : label, () => this.sortBy(id, keys))
          .text_size(12).when(at < 0, (p) => p.text_color(t.foreground));
      }))))
      .child(v_flex().id("crew").flex_shrink(1).min_h(0).gap(4).overflow_y_scrollbar()
        .on_mouse_up("left", (_e, cx) => { this.pressed = this.over = null; cx.notify(); })
        .children(list.map((a) => this.member(t, a, now, clashing.has(a.address), demo ? null : (lead = a.depth ? lead : a.address), leads))))
      .when(list.length === 0, (el) => el.child(
        div().px(10).py(8).flex_none().text_color(GOLD).child("NO CREW ABOARD")))
      .when(Boolean(shared("lcars.notice")), (el) => el.child(div().id("notice").flex_none().p(8).bg(t.blocked).text_color(INK).text_size(12).cursor_pointer()
        .on_click(() => setShared("lcars.notice", null)).child(shared("lcars.notice"))))
      .when(away.length > 0 || !seen, (el) => el.child(v_flex().id("away").flex_none().p(8).gap(2).bg(GOLD).text_color(INK).text_size(12).cursor_pointer()
        .on_click(() => {
          // show what the card counted before forgetting it
          if (seen) openView("timeline", { since: seen }, { width: 0.75, height: 0.8 });
          setShared("lcars.looked", Date.now());
        })
        .child(div().text_size(14).child(seen ? "WHILE YOU WERE AWAY" : "WELCOME ABOARD"))
        .child(div().child(seen ? `${away.filter((e) => e.status === "idle").length} FINISHED · ${away.filter((e) => e.status === "blocked").length} ASKED FOR YOU` : "PRESS TO START COUNTING"))))
      .child(div().flex_1().min_h(24).bg(LILAC))
      // pinned under the crew, so a long list can't bury them
      .when(shells.length > 0, (el) => el.child(v_flex().id("shells").flex_none().max_h(180).gap(4).overflow_y_scrollbar().children(shells)))
      .when(Boolean(selected), (el) => el.child(this.selected(t, selected, now)))
      .child(div().id("new-tab").h(56).flex_none().rounded_bl(32).bg(BLUE).text_color(INK)
        .flex().items_end().justify_end().px(10).pb(6).cursor_pointer().hover((s) => s.opacity(0.8))
        .on_click(() => run("tab.new", {})).child("NEW TAB"));
  }

  // Terminals with no agent have no crew row; without this a plain tab can't be found again.
  shells(t, crewList) {
    const manned = new Set(crewList.map((a) => a.address));
    const loose = panes().filter((p) => p.terminal && !p.status && !manned.has(p.terminal));
    if (!loose.length) return [];
    const home = (p) => spaces().find((s) => s.tabs.some((tab) => tab.id === p.tab))?.name ?? "";
    return [
      div().flex_none().px(10).pt(6).text_size(12).text_color(LILAC).child(`SHELLS ${loose.length}`),
      ...loose.map((p) => v_flex().id(`shell-${p.terminal}`).flex_none().px(10).py(4).bg(p.focused ? t.selected : t.raised).when(p.focused, (el) => el.border_l(10).border_color(t.foreground)).text_color(t.foreground)
        .cursor_pointer().hover((s) => s.opacity(0.8))
        .on_click(() => run("pane.focus", { terminal: p.terminal }))
        .child(div().truncate().text_size(14).child((p.name || p.cwd?.split("/").pop() || p.terminal).toUpperCase()))
        .child(div().truncate().text_size(11).text_color(t.muted).child(`${home(p)} · ${p.program?.name ?? "shell"}`.toUpperCase()))),
    ];
  }

  // Criteria stack in the order picked. "Urgent", "Last used" and "My order" are whole orders, so they stand alone.
  sortBy(id, keys) {
    const alone = id === "urgent" || id === "mine" || id === "recent";
    let next = alone ? [id] : keys.filter((k) => k !== "urgent" && k !== "mine" && k !== "recent");
    if (!alone) next = next.includes(id) ? next.filter((k) => k !== id) : [...next, id];
    setShared("lcars.sort", next.length ? next : ["urgent"]);
  }

  // Dragging onto another family moves this one there and switches to your own order.
  drop(a, family, leads, cx) {
    const from = this.pressed, over = this.over;
    this.pressed = this.over = null;
    if (from && over && from !== over) {
      setShared("lcars.order", moved(leads, from, over));
      setShared("lcars.sort", ["mine"]);
    } else if (from === family) answer(a);
    cx.notify();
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

  member(t, a, now, clashing, family, leads) {
    const sense = shared("lcars.sense") ?? {}, tokens = sense.context?.[a.address], files = sense.collisions?.[a.address];
    const cwd = panes().find((p) => p.terminal === a.address)?.cwd;
    const result = Object.entries(shared("lcars.results") ?? {}).find(([root]) => cwd === root || cwd?.startsWith(`${root}/`))?.[1];
    const notes = [files && `⚠ SAME FILE AS ANOTHER (${files.length})`, clashing && "⚠ SHARED CHECKOUT",
      result && !result.ok && "✗ CHECKS FAILED", tokens > 150000 && `CONTEXT ${Math.round(tokens / 1000)}K`].filter(Boolean);
    const color = t[a.status] ?? t.idle;
    const row = v_flex().id(`crew-${a.address}`).flex_none().px(10).py(4).bg(color).text_color(INK)
      .cursor_pointer().hover((s) => s.opacity(0.8))
      .when(Boolean(family), (el) => el
        .on_mouse_down("left", () => { this.pressed = this.over = family; })
        .on_mouse_move((e, cx) => {
          if (!this.pressed) return;
          // let go somewhere else: the button is no longer down
          if (e.pressed_button !== "left") this.pressed = this.over = null;
          else if (this.over === family) return;
          else this.over = family;
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => this.drop(a, family, leads, cx)))
      .when(Boolean(this.pressed) && this.over === family && this.pressed !== family && !a.depth, (el) => el.border_2().border_color(t.foreground))
      .when(this.pressed === family && this.over !== family, (el) => el.opacity(0.5))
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
    const list = shared("lcars.demo") ? demoCrew() : crew(agents(), withSubagents(terminals()));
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
        .child(button("files", BLUE))
        .child(button("git", ORANGE))
        .child(button("settings", LILAC))
        .child(div().flex_1().min_w(0))
        .child(div().flex_none().text_color(t.working).child(`WORKING ${n.working}`))
        .child(div().flex_none().text_color(t.done).child(`DONE ${n.done}`))
        .child(div().flex_none().text_color(t.idle).child(`IDLE ${n.idle}`))
        .child(div().flex_none().text_size(24).text_color(ORANGE).child("LCARS")));
  }
}
