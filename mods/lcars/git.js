// The strip above the app's Changes panel: branch, ahead/behind, pull and push.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, theme, window, shared, setShared, openOverlay } from "herdr";
import { gitStatus } from "./model.js";
import { IDENTIFY, PEEK, isTrusted, trustKey } from "./trust.js";

// The same folder the Changes panel reads.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const cwd = pane?.cwd || f?.cwd || space?.folder;
  return { cwd, on, key: JSON.stringify([on, cwd]) };
}

export class GitStrip {
  constructor(cx) {
    this.info = null;
    cx.timer.every(5000, (cx) => { if (window()?.visible) this.read(cx); });
  }

  read(cx) {
    const at = location();
    if (at.key !== this.at?.key) { this.at = at; this.info = null; this.note = null; }
    else if (this.reading) return;
    if (!at.cwd) return;
    this.reading = at.key;
    cx.spawn(async (cx) => {
      let info = null;
      try {
        const git = (args) => exec("git", args, { cwd: at.cwd, on: at.on });
        const id = await git(IDENTIFY);
        if (id.code === 0) {
          const dir = id.stdout.trim();
          if (isTrusted(shared("lcars.trusted"), at.on, dir)) {
            const r = await git(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "safe.bareRepository=explicit", "status", "--porcelain=v2", "--branch"]);
            if (r.code === 0) info = { ...gitStatus(r.stdout), dir, trusted: true };
          } else {
            const [branch, upstream, counts] = await Promise.all([git(PEEK.branch), git(PEEK.upstream), git(PEEK.counts)]);
            const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
            info = {
              branch: branch.code === 0 ? branch.stdout.trim() : "(detached)",
              upstream: upstream.code === 0 ? upstream.stdout.trim() : null,
              ahead, behind, dir, trusted: false,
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
      .child(div().flex_1().min_h(0).overflow_hidden().text_size(12).text_color(t.muted)
        .child(i && !i.trusted ? `TRUSTING LETS GIT RUN THIS REPO'S OWN HOOKS AND FILTERS${i.ahead || i.behind ? ` · ${i.ahead} AHEAD, ${i.behind} BEHIND` : ""}` : this.note ?? ""));
  }
}
