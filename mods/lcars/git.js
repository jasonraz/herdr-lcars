// The strip above the app's Changes panel: branch, ahead/behind, pull and push.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { panes, exec, hc, theme, window, shared, setShared, openOverlay } from "herdr";
import { gitStatus } from "./model.js";
import { inCheckout } from "./logic.js";
import { location, openView, pill, LILAC, BLUE } from "./ui.js";
import { IDENTIFY, PEEK, isTrusted, repoId, trustKey } from "./trust.js";

export class GitStrip {
  constructor(cx) {
    this.info = null;
    cx.timer.every(5000, (cx) => { if (window()?.visible) this.read(cx); });
  }

  read(cx) {
    const at = location();
    if (at.key !== this.at?.key) { this.at = at; this.info = null; this.note = null; this.armed = null; }
    else if (this.reading) return;
    if (!at.cwd) return;
    this.reading = at.key;
    cx.spawn(async (cx) => {
      let info = null;
      try {
        const git = (args) => exec("git", args, { cwd: at.cwd, on: at.on });
        const id = await git(IDENTIFY);
        const dir = id.code === 0 ? repoId(id.stdout) : null;
        if (dir) {
          if (isTrusted(shared("lcars.trusted"), at.on, dir)) {
            const r = await git(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "safe.bareRepository=explicit", "status", "--porcelain=v2", "--branch"]);
            const merge = await git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]);
            const top = await git(["rev-parse", "--show-toplevel"]);
            if (r.code === 0) info = { ...gitStatus(r.stdout), dir, trusted: true, merging: merge.code === 0, root: top.stdout.trim() };
          } else {
            const [branch, upstream] = await Promise.all([git(PEEK.branch), git(PEEK.upstream)]);
            info = {
              branch: branch.code === 0 ? branch.stdout.trim() : "(detached)",
              upstream: upstream.code === 0 ? upstream.stdout.trim() : null,
              ahead: 0, behind: 0, dir, trusted: false,
            };
          }
        }
      } catch { /* no git or unreachable machine: shown as no repository */ }
      if (this.reading === at.key) this.reading = null;
      if (this.at.key === at.key) { this.info = info; cx.notify(); }
    });
  }

  // Never forced; pull only fast-forwards. Acts on the folder whose status is shown.
  sync(verb, cx) {
    const at = this.at;
    if (this.busy || !this.info?.trusted || at.key !== location().key) return;
    this.busy = verb;
    this.note = null;
    cx.spawn(async (cx) => {
      let note;
      try {
        const r = await exec("git", verb === "pull" ? ["pull", "--ff-only"] : ["push"], { cwd: at.cwd, on: at.on, timeout: 120000 });
        note = r.code === 0 ? `${verb.toUpperCase()} COMPLETE` : (r.stderr || r.stdout).trim().slice(0, 300);
      } catch (e) { note = String(e).slice(0, 300); }
      this.busy = null;
      if (this.at.key === at.key) this.note = note;
      this.read(cx);
      cx.notify();
    });
    cx.notify();
  }

  // Stashing pulls files out from under an agent, so with one active it takes a second press.
  stash(args, cx) {
    if (!this.ready()) return;
    const active = this.checkout().some((p) => p.status === "working" || p.status === "blocked");
    if (active && !this.confirmed(args.join(" "), "AN AGENT IS ACTIVE IN THIS CHECKOUT.", cx)) return;
    this.run("git", ["stash", ...args], args[0].toUpperCase(), cx);
  }

  // Aborting throws away any conflicts already settled, so it always takes two presses.
  abort(cx) {
    if (!this.ready() || !this.confirmed("abort", "ABORTING DISCARDS CONFLICT FIXES MADE SO FAR.", cx)) return;
    this.run("git", ["merge", "--abort"], "ABORT", cx);
  }

  ready() { return !this.busy && Boolean(this.info?.trusted) && this.at.key === location().key; }

  confirmed(action, warning, cx) {
    const armed = `${this.at.key} ${action}`;
    if (this.armed === armed) { this.armed = null; return true; }
    this.armed = armed;
    this.note = `${warning} PRESS AGAIN TO GO AHEAD.`;
    cx.notify();
    return false;
  }

  checkout() { return inCheckout(panes(), this.info?.root, this.at?.on); }

  // The agent here that can take text: never one waiting for an answer.
  agent() { return this.checkout().find((p) => p.status && p.status !== "blocked"); }

  // Opens the branch's pull request in the browser, or the form to make one.
  pr(cx) {
    const at = this.at;
    if (this.busy || !this.info?.trusted || at.key !== location().key) return;
    this.busy = "pr";
    cx.spawn(async (cx) => {
      let note = null;
      try {
        let r = await exec("gh", ["pr", "view", "--web"], { cwd: at.cwd, on: at.on });
        if (r.code !== 0) r = await exec("gh", ["pr", "create", "--web"], { cwd: at.cwd, on: at.on });
        if (r.code !== 0) note = (r.stderr || r.stdout).trim().slice(0, 300);
      } catch (e) { note = String(e).slice(0, 300); }
      this.busy = null;
      if (this.at.key === at.key) this.note = note;
      cx.notify();
    });
    cx.notify();
  }

  tools() {
    const at = this.at;
    if (!this.info?.trusted || at.key !== location().key) return;
    openView("tools", { cwd: this.info.root, on: at.on, space: at.space, dir: this.info.dir }, { width: 0.6, height: 0.7 });
  }

  // Hands a stopped merge to the agent in this checkout.
  resolve(cx) {
    if (!this.ready()) return;
    const agent = this.agent();
    if (!agent) { this.note = "NO AGENT IN THIS CHECKOUT CAN TAKE IT."; cx.notify(); return; }
    this.run("HC", ["send", "--", agent.terminal, "A merge is stopped on conflicts in this checkout. Resolve them, keeping both sides' intent, and finish the merge."], "RESOLVE", cx);
  }

  run(command, args, label, cx) {
    const at = this.at;
    this.busy = label;
    this.note = null;
    cx.spawn(async (cx) => {
      let note;
      try {
        const r = command === "HC" ? await hc(args) : await exec(command, args, { cwd: at.cwd, on: at.on, timeout: 120000 });
        note = r.code === 0 ? `${label} COMPLETE` : (r.stderr || r.stdout).trim().slice(0, 300);
      } catch (e) { note = String(e).slice(0, 300); }
      this.busy = null;
      if (this.at.key === at.key) this.note = note;
      this.read(cx);
      cx.notify();
    });
    cx.notify();
  }

  trust(cx) {
    if (!this.info || this.info.trusted || this.at.key !== location().key) return;
    const list = shared("lcars.trusted");
    setShared("lcars.trusted", [...(Array.isArray(list) ? list : []), trustKey(this.at.on, this.info.dir)]);
    this.read(cx);
  }

  branches() {
    const at = this.at;
    if (this.busy || !this.info?.trusted || at.key !== location().key) return;
    openOverlay({ mod: "lcars", props: { role: "branches", cwd: at.cwd, on: at.on }, kind: "popup", width: 320, height: 380 });
  }

  render(cx) {
    if (location().key !== this.at?.key) this.read(cx);
    else if (shared("lcars.switched") !== this.switched) { this.switched = shared("lcars.switched"); this.read(cx); }
    const t = theme(), i = this.info;
    const button = (verb, color, count) => div().id(verb).flex_1().h(28).rounded(14).flex().items_center().justify_center()
      .bg(i && !this.busy ? color : t.raised).text_color("#000000").cursor_pointer().hover((s) => s.opacity(0.8))
      .on_click((_e, cx) => this.sync(verb, cx))
      .child(this.busy === verb ? `${verb.toUpperCase()}ING…` : `${verb.toUpperCase()}${count ? ` ${count}` : ""}`);
    return v_flex().size_full().gap(6).text_size(14)
      .child(h_flex().id("branch").cursor_pointer().on_click(() => this.branches()).h(28).flex_none().px(12).gap(8).items_center().bg("#ff9900").text_color("#000000").rounded_tr(14)
        .child(div().flex_1().min_w(0).truncate().text_size(16).child(i ? `${i.branch.toUpperCase()} ▾` : "NO REPOSITORY"))
        .when(Boolean(i), (el) => el.child(div().flex_none().child(!i.trusted ? "UNTRUSTED" : i.upstream ? `${i.changes} CHANGED` : "NO UPSTREAM"))))
      .child(h_flex().flex_none().gap(6).when(!i || i.trusted, (el) => el
        .child(button("pull", "#9999ff", i?.behind))
        .child(button("push", "#ffcc66", i?.ahead)))
        .when(Boolean(i) && !i.trusted, (el) => el.child(div().id("trust").flex_1().h(28).rounded(14).flex().items_center().justify_center()
          .bg(t.blocked).text_color("#000000").cursor_pointer().hover((s) => s.opacity(0.8))
          .on_click((_e, cx) => this.trust(cx)).child("TRUST THIS REPO"))))
      .when(Boolean(i?.trusted), (el) => el.child(h_flex().flex_none().gap(6)
        .child(pill("stash", LILAC, "STASH", (_e, cx) => this.stash(["push", "--include-untracked"], cx)).flex_1())
        .child(pill("pop", LILAC, "POP", (_e, cx) => this.stash(["pop"], cx)).flex_1())
        .child(pill("pr", "#ff9900", "PR", (_e, cx) => this.pr(cx)).flex_1())
        .child(pill("tools", BLUE, "CHECKS", () => this.tools()).flex_1())))
      .when(Boolean(i?.merging), (el) => el.child(h_flex().flex_none().gap(6)
        .child(pill("resolve", t.blocked, "ASK AGENT TO RESOLVE", (_e, cx) => this.resolve(cx)).flex_1())
        .child(pill("abort", LILAC, "ABORT MERGE", (_e, cx) => this.abort(cx)).flex_1())))
      .child(div().flex_1().min_h(0).overflow_hidden().text_size(12).text_color(t.muted)
        .child(i && !i.trusted ? `TRUSTING LETS GIT RUN THIS REPO'S OWN HOOKS AND FILTERS` : this.note ?? ""));
  }
}
