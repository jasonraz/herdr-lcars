// Who was in what state when. The top bar records it; this shows it.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, props, shared, setShared, theme, exec } from "herdr";
import { trusted } from "./repo.js";
import { crew } from "./model.js";
import { record, segments, summary } from "./logic.js";
import { GOLD, INK, frame, pill, nameOf, inOrder, jump, close } from "./ui.js";

const RANGES = [["1H", 3600000], ["8H", 28800000], ["24H", 86400000]];
// Older than today gets its date.
const clock = (at) => {
  const d = new Date(at), time = d.toTimeString().slice(0, 5);
  return d.toDateString() === new Date().toDateString() ? time : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
};

// Written only when something changed: setShared redraws every mod.
export function recordNow() {
  const rows = crew(agents(), terminals()).map((a) => ({ ...a, label: nameOf(a) }));
  const { changed, history } = record(shared("lcars.history"), rows, Date.now());
  if (changed) setShared("lcars.history", history);
}

// Your commits in the trusted repositories the crew is working in.
async function commits(from) {
  const done = new Set();
  let out = "";
  for (const p of panes().filter((x) => x.status && x.cwd && !x.terminal?.includes("/"))) {
    try {
      const repo = await trusted(p.cwd, null);
      if (done.has(repo.dir)) continue;
      done.add(repo.dir);
      const me = (await exec("git", ["config", "user.email"], { cwd: repo.root })).stdout.trim();
      const r = await exec("git", ["log", "--all", `--since=${Math.floor(from / 1000)}`, `--author=${me}`, "--format=- %s"], { cwd: repo.root });
      if (r.code === 0 && r.stdout.trim()) out += `\n\n**${repo.name}**\n${r.stdout.trim()}`;
    } catch { /* untrusted or not a repository */ }
  }
  return out;
}

export class History {
  constructor(cx) {
    // opened from the "while you were away" card: only what it counted
    this.since = props()?.since;
    const fits = RANGES.findIndex(([, ms]) => Date.now() - this.since <= ms);
    this.range = !this.since ? 0 : fits < 0 ? RANGES.length - 1 : fits;
    cx.timer.every(10000, (cx) => cx.notify());
  }

  render() {
    const t = theme(), events = shared("lcars.history")?.events ?? [];
    const now = Date.now(), from = now - RANGES[this.range][1];
    const list = inOrder(crew(agents(), terminals()));
    const ranges = RANGES.map(([label], i) => pill(`range-${i}`, i === this.range ? GOLD : t.raised, label,
      (_e, cx) => { this.range = i; cx.notify(); }).when(i !== this.range, (el) => el.text_color(t.foreground)));
    // macOS clipboard; the text goes in as an argument, never as shell source.
    ranges.unshift(pill("copy", GOLD, this.copied ? "COPIED" : "COPY SUMMARY", (_e, cx) => {
      cx.spawn(async (cx) => {
        try {
          const text = summary(events, from, Date.now()) + (await commits(from));
          const r = await exec("sh", ["-c", 'printf %s "$1" | pbcopy', "sh", text]);
          this.copied = r.code === 0;
        } catch { this.copied = false; }
        cx.notify();
      });
    }));
    return frame(this.since ? "TIMELINE · WHILE YOU WERE AWAY" : "TIMELINE", v_flex().flex_1().min_h(0).gap(8)
      .child(v_flex().id("lanes").flex_1().min_h(0).gap(3).overflow_y_scrollbar().children(list.map((a) =>
        h_flex().id(`lane-${a.address}`).h(20).flex_none().gap(8).items_center().cursor_pointer()
          .on_click(() => { close(); jump(a); })
          .child(div().w(220).flex_none().truncate().child(nameOf(a)))
          .child(div().relative().flex_1().h(14).bg(t.raised).children(segments(events, a.address, from, now).map((s) =>
            div().absolute().top(0).h(14).left(`${s.left * 100}%`).w(`${s.width * 100}%`).bg(t[s.status] ?? t.idle)))))))
      .child(div().flex_none().h(22).px(10).flex().items_center().bg(GOLD).text_color(INK).child(this.since ? "FINISHED OR ASKED FOR YOU · PRESS ONE TO GO THERE" : "LOG"))
      .child(v_flex().id("log").h(this.since ? 300 : 160).flex_none().overflow_y_scrollbar().children(
        events.filter((e) => (this.since ? e.at > this.since && (e.status === "idle" || e.status === "blocked") : e.status !== "gone"))
          .sort((a, b) => b.at - a.at).slice(0, 60).map((e, i) =>
          h_flex().id(`event-${i}`).flex_none().gap(10).text_size(12).cursor_pointer().hover((s) => s.opacity(0.8))
            // a terminal that has ended since has nowhere to go
            .on_click(() => { const a = list.find((x) => x.address === e.address); if (a) { close(); jump(a); } })
            .child(div().w(80).flex_none().text_color(t.dim).child(clock(e.at)))
            .child(div().w(90).flex_none().text_color(t[e.status] ?? t.idle).child(e.status === "blocked" ? "NEEDS YOU" : this.since ? "FINISHED" : e.status.toUpperCase()))
            .child(div().truncate().child(e.name))))), ranges);
  }
}
