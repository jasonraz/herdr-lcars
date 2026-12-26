// Modified from the Herdr app's `changes` mod (Apache-2.0, see LICENSE in this folder).
// A copy of the app's `changes` mod with per-file staging; Commit takes only what is staged.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props, shared, hc } from "herdr";
import { hunkPatch, hunkBody, quoted } from "./hunk.js";
import { stageState } from "./stage.js";
import { IDENTIFY, isTrusted, repoId } from "./trust.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
const wideGlyph = /[\p{Ideographic}\p{Emoji_Presentation}\p{Extended_Pictographic}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/gu;

// Keep room for spacing marks and give wide glyphs at least two columns.
function displayColumns(text) {
  let columns = text.length;
  for (const glyph of text.match(wideGlyph) ?? []) {
    if (glyph.length === 1) columns++;
  }
  return columns;
}

// The diff was laid out for 11px text: 20px rows, 7px characters.
const rowHeight = size => Math.ceil(size * 1.8), charWidth = size => size * 0.64;

// Text draws a tab as nothing: pad each to the next 4-column stop.
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Numbers each diff line once, so a frame only draws the rows on screen.
function diffRows(lines) {
  let old = 0, next = 0;
  return lines.map((line) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (match) { old = +match[1]; next = +match[2]; return { kind: "@", text: line }; }
    const kind = line[0];
    if (kind === "-") return { kind, number: old++, text: untab(line.slice(1)) || " " };
    if (kind === "+") return { kind, number: next++, text: untab(line.slice(1)) || " " };
    if (kind === " ") { old++; return { kind, number: next++, text: untab(line.slice(1)) || " " }; }
    return { kind: "", text: line };
  });
}

export default class Changes extends View {
  init(_props, cx) {
    this.files = []; this.rows = []; this.longest = 0; this.gutterChars = 4; this.message = ""; this.handle = cx.focus_handle();
    this.remark = "";
    this.comments = InputState.new({ placeholder: "Comment on this line, Enter to add" });
    this.comments.on("change", () => { this.remark = this.comments.value(); });
    this.comments.on("submit", (_e, cx) => this.noteLine(cx));
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (this.root) sessionStorage.setItem(`draft commit ${this.root}`, this.message);
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading || this.busy) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  // One visit to a folder: results from an earlier visit to the same folder are stale too.
  current(context) {
    return this.context === context && key() === context.key;
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      this.context?.watch?.pending?.cancel();
      this.context = { key: next, on, dirtyAt: 0 }; this.drafted = false; this.line = null; this.hunk = null; this.root = null; this.files = []; this.open = null;
      this.setLines([]); this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.closed = false; this.limited = false; this.untrusted = null;
      this.loading = false;
    }
    // A load left behind in another folder (a slow git, a read that never ends) must not hold this one.
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading || this.busy) return;
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (!this.current(context)) return;
        if (top.code !== 0) { this.root = null; this.files = []; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        // Nothing that compares files runs, and nothing is watched, until the repository is trusted.
        const id = await exec("git", IDENTIFY, { cwd, on });
        if (!this.current(context)) return;
        const dir = id.code === 0 ? repoId(id.stdout) : null;
        if (!isTrusted(shared("lcars.trusted"), on, dir)) {
          this.root = null; this.files = []; this.setLines([]); this.open = null;
          this.untrusted = dir;
          this.error = dir ? "Untrusted repository: use TRUST THIS REPO above" : "This git folder borrows another repository: not scanned";
          return;
        }
        this.untrusted = null;
        this.watch(root, context, cx);
        const scan = await repoStatus(root, on, request, cx, () => this.context === context);
        if (!scan || !this.current(context)) return;
        const { status, started, pollAt, watchAt } = scan;
        context.lastStatus = started;
        context.pollAt = pollAt;
        context.watchAt = watchAt;
        // A failed scan still answers the edit that asked for it: retrying at once would spin.
        if (context.dirtyAt <= started) context.dirtyAt = 0;
        if (scan.error) throw scan.error;
        if (status.code !== 0) throw new Error(status.stderr);
        if (request.urgent && request.after > started) context.catchUp = true;
        const entries = status.stdout.split("\0").filter(Boolean), shown = entries.slice(0, 1000);
        const tracked = shown.some(entry => !entry.startsWith("??"));
        const hasHead = tracked && (await git(["rev-parse", "--verify", "HEAD"])).code === 0;
        const stats = {};
        const results = !tracked ? [] : hasHead ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = [];
        for (const entry of shown) {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
          const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
          const stat = stats[path] ?? { add: 0, del: 0 };
          files.push({ path, status: s, fresh, staged: stageState(xy), ...stat });
        }
        if (!this.current(context)) return;
        this.root = root; this.on = on; this.hasHead = hasHead; this.files = files; this.limited = entries.length > 1000; this.error = null;
        // the unsent commit message comes back with its folder
        if (!this.drafted) { this.drafted = true; this.message = sessionStorage.getItem(`draft commit ${root}`) ?? ""; this.input.set_value(this.message); }
        if (this.open && !files.some((f) => f.path === this.open)) { this.open = null; this.setLines([]); this.line = null; this.hunk = null; }
        // The first file's diff shows until you pick another.
        if (!this.open && !this.closed && files.length) this.open = files[0].path;
        if (this.open) {
          try { await this.load(this.open, context); }
          catch { if (this.current(context)) this.setLines(["Cannot preview this diff (too large or unreadable)"]); }
        }
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  async load(path, context) {
    const file = this.files.find((f) => f.path === path), root = this.root, on = this.on;
    if (!file) return;
    let lines;
    if (file.fresh || (!this.hasHead && file.status === "A")) {
      const text = await readTextFile(`${root}/${path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        file.add = countLines(text);
        lines = [`@@ -0,0 +1,${file.add} @@`, ...text.slice(0, 400000).replace(/\n$/, "").split("\n").slice(0, 1500).map(l => `+${l}`)];
      }
    } else {
      const r = await exec("git", [...READ, "diff", ...(this.hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", path], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      if (this.current(context) && this.open === path) this.diff = r.stdout;
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [file.binary ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (this.current(context) && this.open === path) this.setLines(lines.slice(0, 1500).map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line));
  }

  setLines(lines) {
    this.rows = diffRows(lines);
    this.longest = Math.max(0, ...this.rows.map(row => displayColumns(row.text)));
    this.gutterChars = Math.max(4, String(Math.max(0, ...this.rows.map(row => row.number ?? 0))).length);
  }

  pick(path, cx) {
    this.open = this.open === path ? null : path; this.setLines([]); this.note = null; this.line = null; this.hunk = null;
    this.closed = !this.open;
    const context = this.context;
    if (this.open) cx.spawn(async (cx) => {
      try { await this.load(path, context); }
      catch (e) { if (this.current(context) && this.open === path) this.note = `Cannot preview this diff (too large or unreadable): ${e}`; }
      cx.notify();
    });
    cx.notify();
  }

  // Stages the whole file, or unstages it when all of it already is. Conflicts are left alone.
  toggle(file, cx) {
    if (file.staged === "conflict" || !this.root || this.busy || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context;
    this.busy = true; this.staging = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        const verb = file.staged === "all" ? ["reset", "-q"] : ["add", "-A"];
        const r = await exec("git", ["--literal-pathspecs", ...verb, "--", file.path], { cwd: root, on });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
      } catch (e) { if (this.current(context)) this.note = `Staging failed: ${e}`; }
      finally {
        this.busy = false; this.staging = false; context.dirtyAt = Date.now() + 1;
        this.refresh(cx, true); cx.notify();
      }
    });
    cx.notify();
  }

  // Offered only while nothing of the file is staged, where the diff shown is the diff to the index.
  select(index, cx) {
    const row = this.rows[index], file = this.files.find((f) => f.path === this.open);
    if (row?.kind === "@" && file?.staged === "none" && !file.fresh) {
      // which hunk the header opens, counted from the top, and what it held when picked
      const hunk = this.rows.slice(0, index).filter((r) => r.kind === "@").length;
      this.hunk = { index: hunk, body: hunkBody(hunkPatch(this.diff ?? "", hunk)) };
      this.line = null;
    } else if (row?.number !== undefined) {
      this.line = { path: this.open, number: row.number };
      this.hunk = null;
    }
    cx.notify();
  }

  stageHunk(cx) {
    const picked = this.hunk;
    if (!picked?.body) return;
    const file = this.files.find((f) => f.path === this.open);
    if (file?.staged !== "none" || file.fresh || this.busy || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context;
    this.busy = true; this.staging = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        const diff = await exec("git", ["--literal-pathspecs", ...READ, "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--", file.path], { cwd: root, on });
        const patch = diff.code === 0 ? hunkPatch(diff.stdout, picked.index) : null;
        if (hunkBody(patch) !== picked.body) throw new Error("The file changed since you picked that hunk.");
        // The patch goes in as an argument, never as shell source.
        const r = await exec("sh", ["-c", 'printf %s "$1" | git apply --cached -', "sh", patch], { cwd: root, on });
        if (r.code !== 0) throw new Error(r.stderr.trim());
      } catch (e) { if (this.current(context)) this.note = `Staging failed: ${e}`; }
      finally {
        this.busy = false; this.staging = false; this.hunk = null; context.dirtyAt = Date.now() + 1;
        this.refresh(cx, true); cx.notify();
      }
    });
    cx.notify();
  }

  // Comments wait here, per checkout, until you send them together.
  noteKey() { return `notes ${this.on ?? ""} ${this.root}`; }
  notes() { try { return JSON.parse(sessionStorage.getItem(this.noteKey())) ?? []; } catch { return []; } }

  keepNotes(list, cx) {
    sessionStorage.setItem(this.noteKey(), JSON.stringify(list));
    cx.notify();
  }

  noteLine(cx) {
    const text = this.remark.trim(), line = this.line;
    if (!text || !line) return;
    this.line = null; this.remark = ""; this.comments.set_value("");
    this.keepNotes([...this.notes(), { path: line.path, number: line.number, text }], cx);
  }

  // Sends them to the agent in this checkout; never to one waiting for an answer.
  comment(cx) {
    const notes = this.notes(), root = this.root, stored = this.noteKey();
    if (!notes.length || this.sending) return;
    // this checkout on this machine only: the same path exists on others
    const agent = panes().find((p) => p.terminal && p.status && p.status !== "blocked" && (p.cwd === root || p.cwd?.startsWith(`${root}/`))
      && (p.terminal.includes("/") ? p.terminal.split("/")[0] : null) === (this.on ?? null));
    if (!agent) { this.note = "No agent in this checkout can take a comment."; cx.notify(); return; }
    this.sending = true;
    cx.spawn(async (cx) => {
      try {
        const body = notes.map((n) => `- line ${n.number} of the file named ${quoted(n.path)} (only a file name): ${n.text}`).join("\n");
        const r = await hc(["send", "--", agent.terminal, `Review comments on your changes:\n${body}`]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        // by the folder they came from, and only the ones that went: you may have moved on or added more
        const sent = new Set(notes.map((n) => JSON.stringify(n)));
        const left = JSON.parse(sessionStorage.getItem(stored) ?? "[]").filter((n) => !sent.has(JSON.stringify(n)));
        sessionStorage.setItem(stored, JSON.stringify(left));
        cx.notify();
      } catch (e) { this.note = `Comments not sent: ${e}`; }
      this.sending = false;
      cx.notify();
    });
  }

  stagedCount() { return this.files.filter((f) => f.staged === "all" || f.staged === "part").length; }

  commit(cx) {
    if (!this.stagedCount() || !this.message.trim() || !this.root || this.busy || this.loading || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on, timeout: 600000 });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        sessionStorage.removeItem(`draft commit ${root}`);
        if (this.current(context)) { this.message = ""; this.input.set_value(""); }
      } catch (e) { if (this.current(context)) this.note = `Commit failed: ${e}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  gutter(size) { return Math.ceil(this.gutterChars * charWidth(size)) + 2; }

  diffRow({ kind, number, text }, t, size) {
    const height = rowHeight(size);
    if (kind === "@") {
      const file = this.files.find((f) => f.path === this.open);
      return h_flex().w_full().px(12).h(height).flex_none().gap(10).bg(t.raised).text_color(t.dim)
        .when(file?.staged === "none" && !file.fresh, (e) => e.child(div().flex_none().text_color(t.accent).child("Select")))
        .child(div().flex_1().min_w(0).truncate().child(text));
    }
    return h_flex().w_full().h(height).flex_none().gap(10).when(kind === "+", (e) => e.bg(t.ansi2 + "18")).when(kind === "-", (e) => e.bg(t.ansi1 + "18"))
      .child(div().w(this.gutter(size)).flex_none().text_right().text_color(t.dim).child(number === undefined ? "" : String(number)))
      .child(div().flex_1().min_w(0).truncate().child(text));
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else if (this.untrusted && isTrusted(shared("lcars.trusted"), this.context.on, this.untrusted)) this.refresh(cx, true);
    else this.refreshIfDue(cx);
    const t = theme(), size = settings().font_size, add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const staged = this.stagedCount();
    const enabled = Boolean(staged && this.message.trim() && this.root && !this.busy && !this.loading);
    const bare = props()?.bare === true;
    return v_flex().id("changes").size_full().relative().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      // faint line art behind the list, shipped with the lcars mod
      .child(div().absolute().top(0).left(0).right(0).bottom(0).child(image("mods/lcars/art/top.png").size_full()))
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Changes"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${this.files.length} files`))
        .child(div().flex_1()).child(div().text_size(11).text_color(t.ansi2).child(`+${add}`)).child(div().text_size(11).text_color(t.ansi1).child(`−${del}`)))
      // overflow_y_scrollbar() wraps the list, so its flex sizing never reached the panel's layout.
      .child(div().flex_1().min_h(44).max_h(this.files.length * 28 + 12).relative().border_b(1).border_color(t.border)
        .child(v_flex().id("changes-list").absolute().inset_0().overflow_y_scroll().p(6).children(this.files.map((f) => {
        const parts = f.path.split("/"), name = parts.pop();
        return h_flex().id(`change-${f.path}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer().when(this.open === f.path, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.pick(f.path, cx))
          .child(div().id(`stage-${f.path}`).w(16).h(16).flex_none().flex().items_center().justify_center().rounded(4).border_1()
            .border_color(f.staged === "conflict" ? t.blocked : t.input).bg(f.staged === "all" ? t.done : f.staged === "part" ? t.input : t.background)
            .text_color(t.background).text_size(11)
            .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(f, cx); })
            .child(f.staged === "all" ? "✓" : f.staged === "part" ? "–" : ""))
          .child(div().w(14).text_size(11).text_color(f.status === "A" ? t.ansi2 : f.status === "D" ? t.ansi1 : f.status === "U" ? t.ansi1 : t.blocked).child(f.status))
          .child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(parts.length ? parts.join("/") + "/" : "")).child(div().max_w(260).min_w(0).truncate().child(name)))
          .when(f.add > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`+${f.add}`))).when(f.del > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`−${f.del}`)));
      })).when(!this.files.length, (e) => e.child(div().p(8).text_color(t.dim).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder")))))
        .child(Scrollbar.vertical("changes-list").absolute().inset_0()))
      .when(this.limited, el => el.child(div().px(12).py(4).text_size(11).text_color(t.dim).child("Showing the first 1,000 changed files")))
      .child(div().flex_1().min_h(0).relative().font_family(settings().font_family ?? "JetBrains Mono").text_size(size)
        .child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(Math.max(300, this.longest * charWidth(size) + this.gutter(size) + 20)).h_full().child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
            (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, size))).size_full().on_item_click((key, cx) => this.select(+key, cx)))))
        .child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0())
        .when(!this.open && this.files.length > 0, (e) => e.child(div().absolute().top(6).px(12).text_size(11).text_color(t.dim).child("Select a file to view its changes"))))
      .when(Boolean(this.hunk), (e) => e.child(h_flex().flex_none().px(10).pt(8).gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.muted).child(`Hunk ${this.hunk.index + 1}`))
        .child(div().id("stage-hunk").h(28).px(12).flex().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground)
          .text_size(12).cursor_pointer().child("Stage hunk").on_click((_e, cx) => this.stageHunk(cx)))))
      .when(Boolean(this.line), (e) => e.child(h_flex().flex_none().px(10).pt(8).gap(8).items_center()
        .child(div().flex_none().text_size(11).text_color(t.muted).child(`Line ${this.line.number}`))
        .child(div().flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(t.accent)
          .child(Input.new(this.comments).h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("send-comment").h(32).px(12).flex().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground)
          .text_size(12).cursor_pointer().child("Add").on_click((_e, cx) => this.noteLine(cx)))))
      .when(Boolean(this.root) && this.notes().length > 0, (el) => el.child(v_flex().flex_none().px(10).pt(6).gap(3)
        .children(this.notes().slice(-4).map((n) => div().truncate().text_size(11).text_color(t.muted).child(`${n.path.split("/").pop()}:${n.number} ${n.text}`)))
        .child(h_flex().gap(8)
          .child(div().id("send-notes").h(28).px(12).flex().items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).text_size(12).cursor_pointer()
            .child(`Send ${this.notes().length} comment${this.notes().length === 1 ? "" : "s"}`).on_click((_e, cx) => this.comment(cx)))
          .child(div().id("drop-notes").h(28).px(12).flex().items_center().rounded(8).bg(t.raised).text_size(12).cursor_pointer()
            .child("Discard").on_click((_e, cx) => this.keepNotes([], cx))))))
      .when(Boolean(this.note), (e) => e.child(div().px(10).pb(8).text_size(11).text_color(t.ansi1).child(this.note)))
      .child(h_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .child(div().id("commit-message").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("commit").h(32).px(14).flex().items_center().rounded(8).bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim).text_size(12).when(enabled, (e) => e.cursor_pointer()).on_click((_e, cx) => this.commit(cx)).child(this.busy && !this.staging ? "Committing…" : staged ? `Commit ${staged}` : "Commit")));
  }
}
