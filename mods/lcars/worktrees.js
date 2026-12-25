// Every worktree of the repository: how it stands, open it or clean it up, and what a new one needs.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { panes, run, shared, setShared, props, theme, checking } from "herdr";
import { call, trusted } from "./repo.js";
import { worktrees, inCheckout } from "./logic.js";
import { ORANGE, GOLD, BLUE, LILAC, frame, pill, close } from "./ui.js";

const QUIET = ["--no-optional-locks", "-c", "core.fsmonitor=false"];

export class Worktrees {
  constructor(cx) {
    const saved = shared("lcars.setup")?.[props().dir] ?? {};
    this.files = saved.files ?? "";
    this.command = saved.command ?? "";
    this.filesInput = InputState.new({ value: this.files, placeholder: "Ignored files to copy, e.g. .env config/local.json" });
    this.filesInput.on("change", () => { this.files = this.filesInput.value(); });
    this.commandInput = InputState.new({ value: this.command, placeholder: "Command to run in a new worktree, e.g. npm install" });
    this.commandInput.on("change", () => { this.command = this.commandInput.value(); });
    if (!checking()) this.load(cx);
  }

  load(cx) {
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        if (on) throw new Error("Worktrees are managed on this computer only.");
        const repo = await trusted(cwd, on);
        const trees = worktrees(await call("git", ["worktree", "list", "--porcelain"], repo.root)).filter((w) => w.path);
        const main = trees[0].path;
        const merged = new Set((await call("git", ["branch", "--merged", "origin/HEAD", "--format=%(refname:short)"], main)
          .catch(() => call("git", ["branch", "--merged", "HEAD", "--format=%(refname:short)"], main))).split("\n"));
        this.trees = await Promise.all(trees.map(async (w, i) => {
          const count = (text) => text.split("\n").filter(Boolean).length;
          try {
            return { ...w, main: i === 0, merged: merged.has(w.branch),
              dirty: count(await call("git", [...QUIET, "status", "--porcelain"], w.path)),
              unpushed: count(await call("git", ["log", "--no-show-signature", "--format=%h", "HEAD", "--not", "--remotes"], w.path)) };
          } catch { return { ...w, main: i === 0, gone: true }; }
        }));
        this.root = main;
        this.dir = repo.dir;
      } catch (e) { this.note = String(e).slice(0, 300); }
      cx.notify();
    });
  }

  // Never forced: git itself refuses while there is uncommitted work.
  remove(w, cx) {
    if (this.busy) return;
    if (inCheckout(panes(), w.path, null).length) { this.note = "CLOSE THE TERMINALS IN IT FIRST."; return cx.notify(); }
    if (this.armed !== w.path) {
      this.armed = w.path;
      this.note = `REMOVING DELETES THE FOLDER, IGNORED FILES INCLUDED. PRESS REMOVE AGAIN.`;
      return cx.notify();
    }
    this.busy = true;
    this.armed = null;
    cx.spawn(async (cx) => {
      try {
        await call("git", ["worktree", "remove", w.path], this.root);
        // -d refuses a branch that is not merged
        const gone = w.merged && w.branch ? await call("git", ["branch", "-d", w.branch], this.root).then(() => true, () => false) : false;
        this.note = gone ? "REMOVED, AND ITS MERGED BRANCH WITH IT" : "REMOVED. THE BRANCH IS KEPT.";
      } catch (e) { this.note = String(e).slice(0, 300); }
      this.busy = false;
      this.load(cx);
    });
  }

  save(cx) {
    if (!this.dir) { this.note = "OPEN THIS FROM A TRUSTED REPOSITORY ON THIS COMPUTER FIRST."; return cx.notify(); }
    setShared("lcars.setup", { ...shared("lcars.setup"), [this.dir]: { files: this.files.trim(), command: this.command.trim() } });
    this.note = "SETUP SAVED";
    cx.notify();
  }

  row(t, w, i) {
    const state = w.gone ? "FOLDER IS MISSING" : [w.main && "MAIN CHECKOUT", w.dirty ? `${w.dirty} UNCOMMITTED` : "CLEAN",
      w.unpushed ? `${w.unpushed} ON NO REMOTE` : null, !w.main && w.merged && "MERGED"].filter(Boolean).join(" · ");
    const agents = inCheckout(panes(), w.path, null).filter((p) => p.status).length;
    return h_flex().id(`tree-${i}`).flex_none().px(10).py(4).gap(8).rounded(10).items_center().bg(t.raised)
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().child(w.branch ?? "DETACHED"))
        .child(div().truncate().text_size(11).text_color(t.dim).child(w.path)))
      .child(div().flex_none().text_size(12).text_color(w.dirty || w.unpushed ? GOLD : t.muted).child(agents && !w.main ? `${agents} AGENT · ${state}` : state))
      .child(pill(`open-${i}`, BLUE, "OPEN", () => { const { space } = props(); close(); run("tab.new", { space, folder: w.path }); }))
      .when(!w.main, (el) => el.child(pill(`remove-${i}`, this.armed === w.path ? t.blocked : LILAC, "REMOVE", (_e, cx) => this.remove(w, cx))));
  }

  render() {
    const t = theme();
    const field = (input) => div().flex_none().child(Input.new(input).h(30).px(10).rounded(9).border(1).border_color(ORANGE));
    return frame("WORKTREES", v_flex().flex_1().min_h(0).gap(6)
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .child(v_flex().id("trees").flex_1().min_h(0).gap(4).overflow_y_scrollbar().children((this.trees ?? []).map((w, i) => this.row(t, w, i))))
      .child(div().flex_none().text_color(t.muted).child("SETUP FOR EACH NEW WORKTREE (runs on this computer, set only by you)"))
      .child(field(this.filesInput))
      .child(field(this.commandInput))
      .child(h_flex().flex_none().child(pill("save", GOLD, "SAVE SETUP", (_e, cx) => this.save(cx)))));
  }
}
