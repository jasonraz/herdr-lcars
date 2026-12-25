// Pull requests: this branch's, and those waiting for your review.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, hc, panes, appHome, readTextFile, writeTextFile, props, theme, checking } from "herdr";
import { call, trusted } from "./repo.js";
import { diffLines } from "./extras.js";
import { draft, keepDraft } from "./drafts.js";
import { inCheckout, tail, feedbackPrompt } from "./logic.js";
import { ORANGE, GOLD, BLUE, LILAC, frame, pill } from "./ui.js";

const FIELDS = "number,headRefOid,title,body,url,state,isDraft,mergeable,reviewDecision,headRefName,comments,reviews,statusCheckRollup";

export class Pulls {
  constructor(cx) {
    this.tab = props().tab ?? "mine";
    this.text = "";
    this.input = InputState.new({ placeholder: "Comment or review text" });
    this.input.on("change", () => { this.text = this.input.value(); if (this.pr) keepDraft(`pr ${this.pr.url}`, this.text); });
    this.notes = [];
    this.title = "";
    this.titleInput = InputState.new({ placeholder: "Title of the new pull request" });
    this.titleInput.on("change", () => { this.title = this.titleInput.value(); });
    if (!checking()) this.load(cx);
  }

  // `-R repo` names a pull request of another repository; without it gh reads this checkout.
  gh(args) {
    const { cwd, on } = props();
    return call("gh", args, this.repo ? undefined : cwd, this.repo ? undefined : on);
  }

  work(cx, job) {
    if (this.busy) return;
    this.busy = true;
    this.note = null;
    cx.spawn(async (cx) => {
      try { await job(cx); }
      catch (e) { this.note = String(e).slice(0, 400); }
      this.busy = false;
      cx.notify();
    });
    cx.notify();
  }

  load(cx) {
    this.work(cx, async () => {
      this.pr = this.diff = this.list = this.repo = null;
      if (this.tab === "inbox") {
        this.list = JSON.parse(await call("gh", ["search", "prs", "--review-requested=@me", "--state=open", "--limit", "40", "--json", "number,title,repository,author"]));
        return;
      }
      const { cwd, on } = props();
      this.local = await trusted(cwd, on);
      const r = await exec("gh", ["pr", "view", "--json", FIELDS], { cwd, on, timeout: 60000 });
      if (r.code === 0) { this.pr = JSON.parse(r.stdout); this.restore(); }
      else if (/no pull requests found/i.test(r.stderr)) this.none = true;
      else throw new Error(r.stderr.trim());
    });
  }

  show(item, cx) {
    this.work(cx, async () => {
      this.repo = item.repository.nameWithOwner;
      this.diff = null;
      this.pr = JSON.parse(await this.gh(["pr", "view", String(item.number), "-R", this.repo, "--json", FIELDS]));
      this.restore();
    });
  }

  restore() {
    this.text = draft(`pr ${this.pr.url}`);
    this.input.set_value(this.text);
    this.notes = JSON.parse(draft(`prnotes ${this.pr.url}`) || "[]");
    this.at = null;
  }

  keepNotes(notes, cx) {
    this.notes = notes;
    keepDraft(`prnotes ${this.pr.url}`, JSON.stringify(notes));
    cx.notify();
  }

  addNote(cx) {
    const text = this.text.trim();
    if (!this.at || !text) { this.note = "PICK A LINE OF THE DIFF AND WRITE SOMETHING."; return cx.notify(); }
    const { path, line, side } = this.at;
    this.at = null; this.text = ""; this.input.set_value(""); keepDraft(`pr ${this.pr.url}`, "");
    // the line numbers belong to the commit they were read from
    this.keepNotes([...this.notes, { path, line, side, body: text, commit: this.pr.headRefOid }], cx);
  }

  // A verdict and its line comments go as one review, through the API.
  async review(event, body) {
    await this.unmoved();
    if (this.notes.some((n) => n.commit !== this.pr.headRefOid)) throw new Error("Some line comments are about an older commit. Discard them and add them again.");
    const json = JSON.stringify({ event, body, commit_id: this.pr.headRefOid, comments: this.notes.map(({ path, line, side, body }) => ({ path, line, side, body })) });
    const file = `${appHome()}/data/lcars-review.json`;
    await writeTextFile(file, json, await readTextFile(file));
    await this.gh(["api", `repos/${this.repo ?? "{owner}/{repo}"}/pulls/${this.pr.number}/reviews`, "--input", file]);
  }

  target() { return [String(this.pr.number), ...(this.repo ? ["-R", this.repo] : [])]; }

  send(kind, cx) {
    const text = this.text.trim();
    // GitHub wants a reason with a request for changes
    if (kind !== "approve" && !text && (kind === "changes" || !this.notes.length)) { this.note = "WRITE SOMETHING FIRST."; return cx.notify(); }
    const event = { comment: "COMMENT", approve: "APPROVE", changes: "REQUEST_CHANGES" }[kind];
    this.work(cx, async (cx) => {
      // the review file is written on this computer
      if (props().on && !this.repo && this.notes.length) throw new Error("Line comments can only be sent from this computer.");
      if (kind === "comment" && !this.notes.length) await this.gh(["pr", "comment", ...this.target(), "--body", text]);
      else if (props().on && !this.repo) { await this.unmoved(); await this.gh(["pr", "review", ...this.target(), kind === "approve" ? "--approve" : "--request-changes", "--body", text]); }
      else await this.review(event, text);
      this.text = ""; this.input.set_value(""); keepDraft(`pr ${this.pr.url}`, "");
      this.keepNotes([], cx);
      this.note = "SENT";
    });
  }

  // New commits since this was loaded mean nobody has looked at them.
  async unmoved() {
    const now = JSON.parse(await this.gh(["pr", "view", ...this.target(), "--json", "headRefOid"])).headRefOid;
    if (now !== this.pr.headRefOid) { this.diff = null; this.armed = null; throw new Error("New commits arrived. Open the pull request again."); }
  }

  merge(cx) {
    if (this.armed !== this.pr.headRefOid) { this.armed = this.pr.headRefOid; this.note = "PRESS MERGE AGAIN TO MERGE THIS PULL REQUEST."; return cx.notify(); }
    this.armed = null;
    this.work(cx, async () => { await this.gh(["pr", "merge", ...this.target(), "--merge", "--match-head-commit", this.pr.headRefOid]); this.note = "MERGED"; });
  }

  create(cx) {
    const title = this.title.trim();
    if (!title) { this.note = "GIVE IT A TITLE."; return cx.notify(); }
    const { cwd, on } = props();
    this.work(cx, async (cx) => {
      const branch = (await call("git", ["branch", "--show-current"], cwd, on)).trim();
      const main = JSON.parse(await this.gh(["repo", "view", "--json", "defaultBranchRef"])).defaultBranchRef?.name;
      // pushing comes first, so on the default branch it would publish before gh could refuse
      if (!branch || branch === main) throw new Error("Switch to a branch of your own first.");
      await call("git", ["push", "-u", "origin", "HEAD"], cwd, on);
      await this.gh(["pr", "create", "--title", title, "--body", this.text.trim()]);
      this.none = false;
      this.busy = false;
      this.load(cx);
    });
  }

  // The agent is told where to read the feedback, never handed it as orders.
  delegate(cx) {
    const { on } = props();
    const agent = inCheckout(panes(), this.local.root, on).find((p) => p.status && p.status !== "blocked");
    if (!agent) { this.note = "NO AGENT IN THIS CHECKOUT CAN TAKE IT."; return cx.notify(); }
    this.work(cx, async () => {
      const r = await hc(["send", "--", agent.terminal, feedbackPrompt(this.pr.number)]);
      if (r.code !== 0) throw new Error(r.stderr || r.stdout);
      this.note = "HANDED TO THE AGENT";
    });
  }

  detail(t) {
    const p = this.pr;
    const bad = (c) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"].includes(c.conclusion ?? c.state);
    const notes = [...(p.reviews ?? []).filter((r) => r.body || r.state !== "COMMENTED").map((r) => [`${r.author?.login} · ${r.state}`, r.body]),
      ...(p.comments ?? []).map((c) => [c.author?.login, c.body])];
    return v_flex().id("pr").flex_1().min_h(0).gap(6).overflow_y_scrollbar()
      .child(div().flex_none().text_size(18).child(`#${p.number} ${p.title}`))
      .child(div().flex_none().text_color(t.muted).child(`${p.headRefName} · ${p.state}${p.isDraft ? " · DRAFT" : ""} · ${p.mergeable} · ${p.reviewDecision || "NO REVIEW YET"}`))
      .children((p.statusCheckRollup ?? []).map((c) => div().flex_none().text_color(bad(c) ? t.blocked : t.working)
        .child(`${bad(c) ? "✗" : "•"} ${c.name ?? c.context} · ${c.conclusion || c.status || c.state}`)))
      .children(tail(p.body, 30).map((line) => div().flex_none().text_size(12).child(line)))
      .children(notes.map(([who, body]) => v_flex().flex_none().p(8).rounded(8).bg(t.raised).text_size(12)
        .child(div().text_color(GOLD).child(who ?? "?")).children(tail(body, 12).map((line) => div().child(line)))))
      .when(Boolean(this.diff), (el) => el.child(v_flex().flex_none().font_family("JetBrains Mono").text_size(11)
        .children(this.diff.map((l, i) => {
          const row = div().flex_none().truncate().text_color(l.text[0] === "+" ? t.working : l.text[0] === "-" ? t.blocked : t.foreground).child(l.text || " ");
          return l.path && l.line ? row.id(`d-${i}`).cursor_pointer().hover((s) => s.bg(t.hover))
            .when(this.at?.i === i, (el) => el.bg(t.selected))
            .on_click((_e, cx) => { this.at = { i, path: l.path, line: l.line, side: l.side }; cx.notify(); }) : row;
        }))));
  }

  render() {
    const t = theme();
    const tabs = [["mine", "THIS BRANCH"], ["inbox", "WAITING FOR MY REVIEW"]].map(([id, label]) =>
      pill(`tab-${id}`, this.tab === id ? GOLD : t.raised, label, (_e, cx) => { if (this.busy) return; this.tab = id; this.none = false; this.load(cx); })
        .when(this.tab !== id, (el) => el.text_color(t.foreground)));
    const body = v_flex().flex_1().min_h(0).gap(8)
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .when(Boolean(this.busy), (el) => el.child(div().flex_none().text_color(t.muted).child("ASKING GITHUB…")));
    if (this.pr) {
      body.child(this.detail(t))
        .when(this.notes.length > 0, (el) => el.child(h_flex().flex_none().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`${this.notes.length} LINE COMMENT(S) GO WITH YOUR NEXT COMMENT, APPROVE OR REQUEST`))
          .child(pill("discard", LILAC, "DISCARD", (_e, cx) => this.keepNotes([], cx)))))
        .child(div().flex_none().child(Input.new(this.input).h(34).px(10).rounded(9).border(1).border_color(ORANGE)))
        .child(h_flex().flex_none().flex_wrap().gap(6)
          .when(Boolean(this.at), (el) => el.child(pill("add-note", GOLD, `ADD COMMENT ON LINE ${this.at.line}`, (_e, cx) => this.addNote(cx))))
          .child(pill("comment", LILAC, "COMMENT", (_e, cx) => this.send("comment", cx)))
          .child(pill("approve", GOLD, "APPROVE", (_e, cx) => this.send("approve", cx)))
          .child(pill("changes", t.blocked, "REQUEST CHANGES", (_e, cx) => this.send("changes", cx)))
          .child(pill("diff", BLUE, "DIFF", (_e, cx) => this.work(cx, async () => {
            const diff = await this.gh(["pr", "diff", ...this.target()]);
            await this.unmoved();
            this.diff = diffLines(diff).slice(0, 600);
          })))
          .child(pill("web", LILAC, "BROWSER", (_e, cx) => this.work(cx, () => this.gh(["pr", "view", ...this.target(), "--web"]))))
          .when(!this.repo, (el) => el.child(pill("fix", BLUE, "ASK AGENT TO ADDRESS", (_e, cx) => this.delegate(cx))))
          .when(this.pr.state === "OPEN", (el) => el.child(pill("merge", ORANGE, "MERGE", (_e, cx) => this.merge(cx))))
          .when(this.tab === "inbox", (el) => el.child(pill("back", LILAC, "BACK", (_e, cx) => this.load(cx)))));
    } else if (this.tab === "inbox") {
      body.child(v_flex().id("inbox").flex_1().min_h(0).gap(4).overflow_y_scrollbar()
        .when(this.list?.length === 0, (el) => el.child(div().text_color(t.muted).child("NOTHING IS WAITING FOR YOU")))
        .children((this.list ?? []).map((p, i) => h_flex().id(`inbox-${i}`).h(28).flex_none().px(10).gap(8).rounded(14).items_center()
          .bg(t.raised).cursor_pointer().hover((s) => s.bg(t.selected)).on_click((_e, cx) => this.show(p, cx))
          .child(div().flex_none().text_color(GOLD).child(`${p.repository.name} #${p.number}`))
          .child(div().flex_1().min_w(0).truncate().child(p.title))
          .child(div().flex_none().text_color(t.muted).child(p.author?.login ?? "")))));
    } else if (this.none) {
      body.child(div().flex_none().child("NO PULL REQUEST FOR THIS BRANCH"))
        .child(div().flex_none().child(Input.new(this.titleInput).h(34).px(10).rounded(9).border(1).border_color(ORANGE)))
        .child(div().flex_none().child(Input.new(this.input).h(34).px(10).rounded(9).border(1).border_color(ORANGE)))
        .child(h_flex().flex_none().child(pill("create", ORANGE, "PUSH AND CREATE", (_e, cx) => this.create(cx))));
    }
    return frame("PULL REQUESTS", body, tabs);
  }
}
