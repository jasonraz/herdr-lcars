// One file in a modal: edit it and save. Unsaved text is kept until saved or thrown away.

import { div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { readTextFile, writeTextFile, closeOverlay, theme, settings, props, checking } from "herdr";
import { indent, sameEndings } from "./text.js";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const LIMIT = 400000;
// Esc closes any dialog, so the edits have to outlive it.
const drafts = globalThis[Symbol.for("lcars.fileDrafts")] ??= new Map();

export class FileEditor {
  constructor(cx) {
    const { root, on, path } = props();
    this.path = `${root.replace(/\/$/, "")}/${path}`;
    this.on = on;
    this.key = JSON.stringify([on, this.path]);
    if (!checking()) this.load(cx);
  }

  load(cx) {
    this.code?.release();
    this.code = null;
    this.error = this.note = null;
    this.dirty = this.discarding = false;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(this.path, { on: this.on });
        if (text === null) this.error = "This file is no longer available.";
        else if (text.includes("\0")) this.error = "Binary file: it can't be edited here.";
        else this.open(text);
      } catch { this.error = "Cannot open this file (binary, over 1 MiB, or unreadable)."; }
      cx.notify();
    });
  }

  open(text) {
    const draft = drafts.get(this.key), t = theme();
    // Read only: a shortened copy would cut the file off when saved, and the app can only write
    // on this computer, so saving another machine's file would overwrite the local one at that path.
    this.locked = Boolean(this.on) || text.length > LIMIT;
    this.original = draft?.original ?? text;
    this.dirty = Boolean(draft);
    if (draft) this.note = "Unsaved edits restored.";
    else if (this.on) this.note = "On another machine: read only.";
    else if (this.locked) this.note = "Too long to edit here: read only, shortened.";
    const ext = this.path.includes(".") ? this.path.split(".").pop() : "txt";
    this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: this.locked, ...indent(text),
      value: draft?.text ?? text.slice(0, LIMIT), font_family: settings().font_family,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
    this.code.on("change", (_e, cx) => {
      const now = sameEndings(this.code.value(), this.original), dirty = now !== this.original;
      if (dirty) drafts.set(this.key, { text: now, original: this.original });
      else drafts.delete(this.key);
      this.discarding = false;
      if (dirty !== this.dirty) { this.dirty = dirty; this.note = null; cx.notify(); }
    });
    this.code.focus();
  }

  save(cx) {
    if (!this.code || this.locked || this.saving || !this.dirty) return;
    const text = sameEndings(this.code.value(), this.original);
    this.saving = true;
    this.error = null;
    cx.spawn(async (cx) => {
      try {
        // refuses if the file on disk is no longer the one that was opened
        await writeTextFile(this.path, text, this.original);
        this.original = text;
        const now = sameEndings(this.code.value(), text);
        this.dirty = now !== text;
        if (this.dirty) drafts.set(this.key, { text: now, original: text });
        else drafts.delete(this.key);
        this.note = "Saved.";
      } catch (e) { this.error = `Not saved: ${String(e).slice(0, 200)}. Your edits are kept; REVERT reloads the file from disk.`; }
      this.saving = false;
      cx.notify();
    });
  }

  // Throwing edits away takes two presses.
  revert(cx) {
    if (this.dirty && !this.discarding) { this.discarding = true; cx.notify(); return; }
    drafts.delete(this.key);
    this.load(cx);
    cx.notify();
  }

  render() {
    const t = theme(), font = settings();
    const button = (id, label, live, color, onClick) => div().id(id).h(24).px(12).flex_none().flex().items_center().rounded(6)
      .bg(live ? color : t.raised).text_color(live ? t.solid_foreground : t.dim).cursor_pointer().hover((s) => s.opacity(0.8))
      .on_click(onClick).child(label);
    return v_flex().size_full().bg(t.background).border(1).border_color(t.accent).rounded(10).overflow_hidden()
      .text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.keystroke.key === "s" && (e.keystroke.modifiers.platform || e.keystroke.modifiers.control)) { cx.stop_propagation(); this.save(cx); }
      })
      .child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().child(`${this.dirty ? "● " : ""}${this.path}`))
        .child(button("save", this.saving ? "SAVING…" : "SAVE", this.dirty && !this.locked, t.solid, (_e, cx) => this.save(cx)))
        .child(button("revert", this.discarding ? "DISCARD EDITS?" : "REVERT", this.dirty || Boolean(this.error), t.blocked, (_e, cx) => this.revert(cx)))
        .child(button("close", "CLOSE", true, t.muted, () => closeOverlay(props().overlay))))
      .when(Boolean(this.error || this.note), (el) => el.child(div().flex_none().px(12).py(4).text_size(12)
        .text_color(this.error ? t.blocked : t.muted).child(this.error ?? this.note)))
      .child(this.code ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().p(12).text_color(t.dim).child(this.error ? "" : "Loading file…"));
  }
}
