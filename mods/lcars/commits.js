// Recent commits with their authors' pictures; pick one to read it.

import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, appHome, props, theme, checking } from "herdr";
import { call, trusted } from "./repo.js";
import { GOLD, frame, pill } from "./ui.js";

// Downloads once. Only GitHub's picture host, and the file is named by the account's number.
const FETCH = 'f="$1/$2"; [ -s "$f" ] || { mkdir -p "$1" && curl -fsSL --proto =https --max-time 10 -o "$f.part" "$3" && mv "$f.part" "$f"; } || exit 1\n' +
  'case $(file -b --mime-type "$f") in image/png) e=png;; image/jpeg) e=jpg;; *) exit 1;; esac; cp -f "$f" "$f.$e" && printf %s "$f.$e"';

export class Commits {
  constructor(cx) {
    this.faces = {};
    if (!checking()) this.load(cx);
  }

  load(cx) {
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        await trusted(cwd, on);
        const log = await call("git", ["log", "-n", "60", "--no-show-signature", "--format=%H%x09%an%x09%ar%x09%s"], cwd, on);
        this.list = log.split("\n").filter(Boolean).map((l) => { const [sha, who, when, ...s] = l.split("\t"); return { sha, who, when, subject: s.join("\t") }; });
        cx.notify();
        if (!on) await this.pictures(cwd, cx);
      } catch (e) { this.note = String(e).slice(0, 300); cx.notify(); }
    });
  }

  // GitHub says which account wrote each commit, so no email leaves this machine.
  async pictures(cwd, cx) {
    const r = await exec("gh", ["api", "repos/{owner}/{repo}/commits?per_page=60"], { cwd, timeout: 60000 });
    if (r.code !== 0) return;
    const got = new Map();
    for (const c of JSON.parse(r.stdout)) {
      const id = c.author?.id, url = c.author?.avatar_url;
      if (!Number.isInteger(id) || !url?.startsWith("https://avatars.githubusercontent.com/")) continue;
      if (!got.has(id)) {
        const f = await exec("sh", ["-c", FETCH, "sh", `${appHome()}/data/lcars-avatars`, String(id), `${url}&s=48`], { timeout: 20000 });
        // image() reads from the app's own folder, so the path is relative to it
        got.set(id, f.code === 0 ? `data/lcars-avatars/${f.stdout.split("/").pop()}` : null);
      }
      if (got.get(id)) this.faces[c.sha] = got.get(id);
    }
    cx.notify();
  }

  show(commit, cx) {
    const { cwd, on } = props();
    cx.spawn(async (cx) => {
      try {
        const text = await call("git", ["show", "--no-ext-diff", "--no-textconv", "--no-show-signature", "--stat", "--patch", commit.sha], cwd, on);
        this.open = { ...commit, lines: text.split("\n").slice(0, 600) };
      } catch (e) { this.note = String(e).slice(0, 300); }
      cx.notify();
    });
  }

  face(sha, who) {
    return this.faces[sha] ? image(this.faces[sha]).size(18).flex_none().rounded(9)
      : div().size(18).flex_none().rounded(9).bg(GOLD).text_color("#000000").flex().items_center().justify_center().text_size(11).child(who[0]?.toUpperCase() ?? "?");
  }

  render() {
    const t = theme();
    if (this.open) {
      return frame("COMMIT", v_flex().id("commit").flex_1().min_h(0).overflow_y_scrollbar().font_family("JetBrains Mono").text_size(11)
        .children(this.open.lines.map((l) => div().flex_none().truncate()
          .text_color(l[0] === "+" ? t.working : l[0] === "-" ? t.blocked : t.foreground).child(l || " "))),
        [pill("back", GOLD, "BACK", (_e, cx) => { this.open = null; cx.notify(); })]);
    }
    return frame("COMMITS", v_flex().flex_1().min_h(0).gap(6)
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .child(v_flex().id("commits").flex_1().min_h(0).gap(3).overflow_y_scrollbar().children((this.list ?? []).map((c, i) =>
        h_flex().id(`commit-${i}`).h(26).flex_none().px(10).gap(8).rounded(13).items_center().bg(t.raised).cursor_pointer()
          .hover((s) => s.bg(t.selected)).on_click((_e, cx) => this.show(c, cx))
          .child(this.face(c.sha, c.who))
          .child(div().flex_1().min_w(0).truncate().child(c.subject))
          .child(div().flex_none().max_w(140).truncate().text_color(t.muted).child(c.who))
          .child(div().w(110).flex_none().text_color(t.dim).text_size(12).child(c.when))))));
  }
}
