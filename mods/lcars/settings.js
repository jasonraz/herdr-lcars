// Looks, demo mode, the queue size, and what each button and command does.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, theme, checking } from "herdr";
import { missingTools } from "./tools-check.js";
import { LOOKS, frame, pill } from "./ui.js";

const HELP = [
  ["FIND", "jump to an agent, branch or view"], ["START", "new agent, optionally in its own worktree"],
  ["MESSAGE", "send one message to several agents"], ["WALL", "every screen, above your terminal; press again to fold"], ["MAP", "who is where and who collides, same panel"],
  ["BOARD", "GitHub issues, queue and autopilot"], ["PRS", "this branch's pull request and your review inbox"],
  ["TIMELINE", "who did what, and a copyable summary"], ["CREW / GIT", "fold the side panels"], ["FILES", "file explorer in place of Git; press again for Git"], ["SORT", "stack criteria, or drag a crew row for your own order"],
  ["COMMITS / WORKTREES", "in the Git panel: history, and cleanup plus new-worktree setup"],
  ["CTRL-ALT + KEY", "F find · S start · M message · W wall · P map · B board · R answer · T timeline"],
  ["", "G git · E files · C commits · O worktrees · K settings"],
  ["On the map", "click it, then arrows and Enter"],
  ["Command palette", "every view is listed under LCARS"],
];

export class Settings {
  constructor(cx) {
    if (!checking()) cx.spawn(async (cx) => { try { this.missing = await missingTools(); cx.notify(); } catch { /* left blank */ } });
  }

  render() {
    const t = theme(), look = shared("lcars.look") ?? "classic", demo = Boolean(shared("lcars.demo"));
    const max = shared("lcars.queue")?.max ?? 2;
    const choice = (id, on, label, click) => pill(id, on ? LOOKS[look].gold : t.raised, label, click).when(!on, (el) => el.text_color(t.foreground));
    const row = (label, ...items) => h_flex().flex_none().gap(6).items_center()
      .child(div().w(130).flex_none().text_color(t.muted).child(label)).children(items);
    return frame("SETTINGS", v_flex().flex_1().min_h(0).gap(10)
      .child(row("LOOK", ...Object.keys(LOOKS).map((name) => choice(`look-${name}`, name === look, name.toUpperCase(), () => setShared("lcars.look", name)))))
      .child(row("QUEUE AT ONCE", ...[1, 2, 3, 4].map((n) => choice(`max-${n}`, n === max, String(n), () => setShared("lcars.queue", { max: n })))))
      .child(row("AGENTS AT ONCE", ...[0, 2, 4, 6, 8].map((n) => choice(`limit-${n}`, n === (shared("lcars.limit") ?? 0), n ? String(n) : "NO LIMIT", () => setShared("lcars.limit", n)))))
      .child(row("MOTION", choice("still", !shared("lcars.still"), shared("lcars.still") ? "OFF" : "ON", () => setShared("lcars.still", !shared("lcars.still")))))
      .child(row("TOOLS", div().text_color(this.missing?.length ? t.blocked : t.foreground).child(!this.missing ? "CHECKING…" : this.missing.length ? `NOT FOUND: ${this.missing.join(", ")}` : "ALL FOUND")))
      .child(row("DEMO CREW", choice("demo", demo, demo ? "ON" : "OFF", () => setShared("lcars.demo", !demo))))
      .child(row("TRUST", pill("untrust", t.blocked, "FORGET TRUSTED REPOSITORIES", () => setShared("lcars.trusted", []))))
      .child(div().flex_none().text_color(t.muted).child("WHAT IS WHERE"))
      .child(v_flex().id("help").flex_1().min_h(0).gap(3).overflow_y_scrollbar().children(HELP.map(([key, text]) =>
        h_flex().flex_none().gap(8).child(div().w(130).flex_none().child(key)).child(div().flex_1().child(text))))));
  }
}
