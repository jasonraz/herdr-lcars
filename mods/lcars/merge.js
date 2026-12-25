// Conflicts side by side: pick a side for each, save, and the file is staged.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, readTextFile, writeTextFile, props, theme, checking } from "herdr";
import { call, trusted } from "./repo.js";
import { parseConflicts, resolveConflicts, hasMarkers } from "./conflicts.js";
import { ORANGE, GOLD, BLUE, INK, frame, pill } from "./ui.js";

export class Merge {
  constructor(cx) {
    this.picks = [];
    if (!checking()) this.load(cx);
  }

  load(cx) {
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        if (on) throw new Error("Conflicts can only be edited on this computer.");
        this.root = (await trusted(cwd, on)).root;
        this.files = (await call("git", ["diff", "--name-only", "--diff-filter=U", "-z"], this.root)).split("\0").filter(Boolean);
        if (this.files.length) await this.open(this.files[0]);
        else { this.file = null; this.parts = null; }
      } catch (e) { this.note = String(e).slice(0, 300); }
      cx.notify();
    });
  }

  async open(file) {
    this.file = file;
    this.picks = [];
    this.parts = null;
    // base, ours and theirs as git holds them, before any markers were written
    for (const stage of [1, 2, 3]) {
      const side = await exec("git", ["cat-file", "blob", `:${stage}:${file}`], { cwd: this.root });
      if (side.code === 0 && hasMarkers(side.stdout)) {
        this.note = "This file has its own lines that look like conflict markers. Settle it in the terminal.";
        return;
      }
    }
    this.original = await readTextFile(`${this.root}/${file}`);
    this.parts = this.original === null ? null : parseConflicts(this.original);
    this.note = this.parts?.some((p) => !("text" in p)) ? null
      : "No conflict markers to pick from here (a deletion, a binary file or a large one). Settle it in the terminal.";
  }

  save(cx) {
    const text = this.parts && resolveConflicts(this.parts, this.picks);
    if (text === null || this.busy) return;
    this.busy = true;
    // picking another file while this writes must not change what gets staged
    const { file, original, root } = this;
    cx.spawn(async (cx) => {
      try {
        // refuses if the file changed since it was read
        await writeTextFile(`${root}/${file}`, text, original);
        await call("git", ["--literal-pathspecs", "add", "--", file], root);
        this.note = null;
        this.load(cx);
      } catch (e) { this.note = String(e).slice(0, 300); cx.notify(); }
      this.busy = false;
    });
  }

  finish(cx) {
    cx.spawn(async (cx) => {
      try {
        await call("git", ["commit", "--no-edit"], this.root, null, 600000);
        this.note = "MERGE COMMITTED";
      } catch (e) { this.note = String(e).slice(0, 300); }
      cx.notify();
    });
  }

  side(t, n, name, text, color) {
    const on = this.picks[n] === name || this.picks[n] === "both";
    return v_flex().id(`side-${n}-${name}`).flex_1().min_w(0).border(2).border_color(on ? color : t.border).rounded(8).cursor_pointer()
      .on_click((_e, cx) => { this.picks[n] = name; cx.notify(); })
      .child(div().h(20).px(8).flex().items_center().bg(color).text_color(INK).text_size(12).child(name === "ours" ? "OURS" : "THEIRS"))
      .child(v_flex().p(6).font_family("JetBrains Mono").text_size(11)
        .children(text.split("\n").slice(0, 80).map((line) => div().flex_none().truncate().child(line || " "))));
  }

  render() {
    const t = theme();
    const conflicts = (this.parts ?? []).filter((p) => !("text" in p));
    const ready = this.parts && resolveConflicts(this.parts, this.picks) !== null && conflicts.length;
    return frame("CONFLICTS", v_flex().flex_1().min_h(0).gap(8)
      .child(h_flex().flex_none().flex_wrap().gap(6).children((this.files ?? []).map((f, i) =>
        pill(`file-${i}`, f === this.file ? GOLD : t.raised, f, (_e, cx) => {
          cx.spawn(async (cx) => { await this.open(f); cx.notify(); });
        }).when(f !== this.file, (el) => el.text_color(t.foreground)))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .when(this.files?.length === 0, (el) => el.child(div().flex_none().child("NO FILES IN CONFLICT"))
        .child(h_flex().flex_none().child(pill("finish", ORANGE, "COMMIT THE MERGE", (_e, cx) => this.finish(cx)))))
      .child(v_flex().id("conflicts").flex_1().min_h(0).gap(10).overflow_y_scrollbar().children(conflicts.map((c, n) =>
        v_flex().flex_none().gap(4)
          .child(h_flex().gap(8).items_center().child(div().flex_1().text_color(t.muted).child(`CONFLICT ${n + 1} OF ${conflicts.length}`))
            .child(pill(`both-${n}`, this.picks[n] === "both" ? GOLD : t.raised, "KEEP BOTH", (_e, cx) => { this.picks[n] = "both"; cx.notify(); })
              .when(this.picks[n] !== "both", (el) => el.text_color(t.foreground))))
          .child(h_flex().gap(8).items_start().child(this.side(t, n, "ours", c.ours, BLUE)).child(this.side(t, n, "theirs", c.theirs, GOLD))))))
      .when(Boolean(ready), (el) => el.child(h_flex().flex_none().justify_end().child(pill("save", ORANGE, "SAVE AND STAGE", (_e, cx) => this.save(cx))))));
  }
}
