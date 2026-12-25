// Looks, demo mode, the queue size, and what each button and command does.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, theme } from "herdr";
import { LOOKS, frame, pill } from "./ui.js";

const HELP = [
  ["FIND", "jump to an agent, branch or view"], ["START", "new agent, optionally in its own worktree"],
  ["MESSAGE", "send one message to several agents"], ["WALL", "every screen, above your terminal; press again to fold"], ["MAP", "who is where and who collides, same panel"],
  ["BOARD", "GitHub issues, queue and autopilot"], ["PRS", "this branch's pull request and your review inbox"],
  ["TIMELINE", "who did what, and a copyable summary"], ["CREW / GIT", "fold the side panels"],
  ["Command palette", "every view is listed under LCARS"],
];

export class Settings {
  render() {
    const t = theme(), look = shared("lcars.look") ?? "classic", demo = Boolean(shared("lcars.demo"));
    const max = shared("lcars.queue")?.max ?? 2;
    const choice = (id, on, label, click) => pill(id, on ? LOOKS[look].gold : t.raised, label, click).when(!on, (el) => el.text_color(t.foreground));
    const row = (label, ...items) => h_flex().flex_none().gap(6).items_center()
      .child(div().w(130).flex_none().text_color(t.muted).child(label)).children(items);
    return frame("SETTINGS", v_flex().flex_1().min_h(0).gap(10)
      .child(row("LOOK", ...Object.keys(LOOKS).map((name) => choice(`look-${name}`, name === look, name.toUpperCase(), () => setShared("lcars.look", name)))))
      .child(row("QUEUE AT ONCE", ...[1, 2, 3, 4].map((n) => choice(`max-${n}`, n === max, String(n), () => setShared("lcars.queue", { max: n })))))
      .child(row("DEMO CREW", choice("demo", demo, demo ? "ON" : "OFF", () => setShared("lcars.demo", !demo))))
      .child(row("TRUST", pill("untrust", t.blocked, "FORGET TRUSTED REPOSITORIES", () => setShared("lcars.trusted", []))))
      .child(div().flex_none().text_color(t.muted).child("WHAT IS WHERE"))
      .child(v_flex().id("help").flex_1().min_h(0).gap(3).overflow_y_scrollbar().children(HELP.map(([key, text]) =>
        h_flex().flex_none().gap(8).child(div().w(130).flex_none().child(key)).child(div().flex_1().child(text))))));
  }
}
