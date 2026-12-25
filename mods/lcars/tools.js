// Checks and a second opinion for the checkout the Git strip shows. The check command is
// only ever what you typed: nothing is read from the repository.

import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, hc, run, panes, knownAgents, shared, setShared, props, theme } from "herdr";
import { tail, inCheckout } from "./logic.js";
import { ORANGE, GOLD, BLUE, frame, pill, close } from "./ui.js";

const REVIEW = "Review this checkout's uncommitted changes and any commits not yet pushed. " +
  "Report bugs and risks, most serious first. Do not change any files.";

export class Tools {
  constructor(cx) {
    const saved = shared("lcars.checks")?.[props().dir] ?? "";
    this.command = saved;
    this.input = InputState.new({ value: saved, placeholder: "Command that checks this repo, e.g. npm test" });
    this.input.on("change", (_e, cx) => { this.command = this.input.value(); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.check(cx));
  }

  check(cx) {
    const command = this.command.trim(), { cwd, on, dir } = props();
    if (!command || this.running) return;
    setShared("lcars.checks", { ...shared("lcars.checks"), [dir]: command });
    this.running = true;
    this.result = null;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-lc", command], { cwd, on, timeout: 600000 });
        this.result = { ok: r.code === 0, lines: tail(`${r.stdout}\n${r.stderr}`, 40), command };
      } catch (e) { this.result = { ok: false, lines: [String(e)], command }; }
      this.running = false;
      cx.notify();
    });
    cx.notify();
  }

  // The agent in this checkout that can take text: never one waiting for an answer.
  agent() {
    const { cwd } = props();
    return inCheckout(panes(), cwd, props().on).find((p) => p.status && p.status !== "blocked");
  }

  // It's told what to run, not handed the output as orders.
  fix(cx) {
    const agent = this.agent();
    if (!agent) return;
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["send", "--", agent.terminal, `The check \`${this.result.command}\` fails here. Run it and fix what it reports.`]);
        if (r.code !== 0) throw new Error(r.stderr || r.stdout);
        close();
      } catch (e) { this.note = String(e).slice(0, 300); cx.notify(); }
    });
  }

  review(cx) {
    const { cwd, on, space } = props();
    cx.spawn(async (cx) => {
      try {
        const agent = (await knownAgents({ on })).find((a) => a.installed && (a.key === "claude" || a.key === "codex"));
        if (!agent) throw new Error("Neither Claude Code nor Codex is installed there.");
        close();
        run("tab.new", { space, name: "review", folder: cwd, argv: agent.run, task: REVIEW });
      } catch (e) { this.note = String(e); cx.notify(); }
    });
  }

  render() {
    const t = theme(), r = this.result, auto = Boolean(shared("lcars.autocheck")?.[props().dir]);
    return frame("CHECKS AND REVIEW", v_flex().flex_1().min_h(0).gap(8)
      .child(div().flex_none().text_color(t.muted).child(`IN ${props().cwd}`))
      .child(Input.new(this.input).h(34).px(10).rounded(9).border(1).border_color(ORANGE))
      .child(h_flex().flex_none().child(pill("auto", auto ? GOLD : t.raised, auto ? "✓ RUN WHEN AN AGENT FINISHES" : "RUN WHEN AN AGENT FINISHES", () => {
        setShared("lcars.checks", { ...shared("lcars.checks"), [props().dir]: this.command.trim() });
        setShared("lcars.autocheck", { ...shared("lcars.autocheck"), [props().dir]: !auto });
      }).when(!auto, (el) => el.text_color(t.foreground))))
      .child(h_flex().flex_none().gap(6)
        .child(pill("check", GOLD, this.running ? "RUNNING…" : "RUN CHECKS", (_e, cx) => this.check(cx)))
        .child(pill("review", BLUE, "SECOND-AGENT REVIEW", (_e, cx) => this.review(cx)))
        .when(Boolean(r) && !r.ok && Boolean(this.agent()), (el) => el.child(pill("fix", t.blocked, "ASK AGENT TO FIX", (_e, cx) => this.fix(cx)))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().text_color(t.blocked).child(this.note)))
      .when(Boolean(r), (el) => el.child(div().flex_none().text_color(r.ok ? t.working : t.blocked).child(r.ok ? "CHECKS PASSED" : "CHECKS FAILED"))
        .child(v_flex().id("output").flex_1().min_h(0).overflow_y_scrollbar().font_family("JetBrains Mono").text_size(11)
          .children(r.lines.map((line) => div().flex_none().child(line))))));
  }
}
