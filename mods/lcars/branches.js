// The popup that switches branches in the folder the Git strip showed.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, panes, props, shared, setShared, closeOverlay, theme } from "herdr";
import { branchList } from "./model.js";
import { inCheckout } from "./logic.js";
import { ORANGE, GOLD, LILAC } from "./ui.js";

export class Branches {
  constructor(cx) {
    this.list = null;
    this.name = "";
    this.clashes = {};
    this.input = InputState.new({ placeholder: "New branch name, Enter to create" });
    this.input.on("change", () => { this.name = this.input.value(); });
    this.input.on("submit", (_e, cx) => {
      const name = this.name.trim();
      if (name && !name.startsWith("-")) this.pick(name, cx, ["switch", "-c"]);
    });
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        const r = await exec("git", ["for-each-ref", "refs/heads", "--sort=-committerdate", "--format=%(refname:short)%09%(HEAD)%09%(worktreepath)"], { cwd, on });
        if (r.code !== 0) throw new Error(r.stderr);
        this.root = top.stdout.replace(/\r?\n$/, "");
        this.list = branchList(r.stdout);
        cx.notify();
        // merge-tree tries the merge in memory: the checkout is never touched.
        for (const b of this.list.filter((x) => !x.current).slice(0, 15)) {
          const m = await exec("git", ["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", b.name], { cwd, on });
          if (m.code === 1) this.clashes[b.name] = m.stdout.trim().split("\n").length - 1;
        }
      } catch (e) { this.note = String(e); }
      cx.notify();
    });
  }

  // git refuses on its own if the switch would overwrite uncommitted work.
  pick(name, cx, verb = ["switch", "--no-guess"]) {
    if (this.busy) return;
    this.busy = name;
    this.note = null;
    const { cwd, on, overlay } = props();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("git", [...verb, name], { cwd, on, timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        setShared("lcars.switched", (shared("lcars.switched") ?? 0) + 1);
        closeOverlay(overlay);
      } catch (e) {
        this.busy = null;
        this.note = String(e).slice(0, 400);
        cx.notify();
      }
    });
    cx.notify();
  }

  render() {
    const t = theme(), { on } = props();
    const busyAgents = inCheckout(panes(), this.root, on).filter((p) => p.status === "working" || p.status === "blocked").length;
    return v_flex().size_full().p(8).gap(6).bg(t.popover).text_size(14).text_color(t.foreground)
      .child(div().flex_none().px(10).h(24).flex().items_center().bg(ORANGE).text_color("#000000").child(on ? `BRANCHES · ${on}` : "BRANCHES"))
      .when(busyAgents > 0, (el) => el.child(div().flex_none().text_color(t.blocked)
        .child(`WARNING: ${busyAgents} AGENT${busyAgents === 1 ? " IS" : "S ARE"} ACTIVE IN THIS CHECKOUT`)))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child(this.note)))
      .child(div().flex_none().child(Input.new(this.input).h(28).px(8).rounded(8).border(1).border_color(ORANGE)))
      .child(v_flex().id("branch-list").flex_1().min_h(0).gap(3).overflow_y_scrollbar()
        .children((this.list ?? []).map((b) => {
          const taken = b.worktree && !b.current;
          return h_flex().id(`branch-${b.name}`).h(26).flex_none().px(10).gap(8).rounded(13).items_center()
            .bg(b.current ? GOLD : t.raised).text_color(b.current ? "#000000" : taken ? t.dim : t.foreground)
            .when(!b.current && !taken, (el) => el.cursor_pointer().hover((s) => s.bg(t.selected))
              .on_click((_e, cx) => this.pick(b.name, cx)))
            .child(div().flex_1().min_w(0).truncate().child(b.name))
            .when(taken, (el) => el.child(div().flex_none().text_size(12).child("IN A WORKTREE")))
            .when(Boolean(this.clashes[b.name]), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked)
              .child(`${this.clashes[b.name]} CONFLICT${this.clashes[b.name] === 1 ? "" : "S"}`)))
            .when(!b.current, (el) => el.child(div().id(`merge-${b.name}`).flex_none().px(8).rounded(9).bg(LILAC)
              .text_color("#000000").text_size(12).cursor_pointer().child("MERGE IN")
              .on_click((_e, cx) => { cx.stop_propagation(); this.pick(b.name, cx, ["merge", "--no-edit"]); })))
            .when(this.busy === b.name, (el) => el.child(div().flex_none().child("SWITCHING…")));
        }))
        .when(!this.list && !this.note, (el) => el.child(div().px(10).text_color(t.muted).child("SCANNING…"))));
  }
}
