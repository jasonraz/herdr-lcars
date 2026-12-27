// Pieces every view uses: the palette, buttons, the dialog frame and where we are.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, run, theme, openOverlay, closeOverlay, props, shared } from "herdr";
import { sortCrew } from "./model.js";
import { withProject } from "./projects.js";

// Importers see these change with the look.
export const LOOKS = {
  classic: { orange: "#ff9900", gold: "#ffcc66", lilac: "#cc99cc", blue: "#9999ff" },
  nemesis: { orange: "#6688cc", gold: "#99ccff", lilac: "#8899bb", blue: "#5577ee" },
  lowerdecks: { orange: "#ff8833", gold: "#ffdd55", lilac: "#dd6644", blue: "#44bbcc" },
  redalert: { orange: "#dd4444", gold: "#ff9966", lilac: "#bb6677", blue: "#ee7777" },
};
export let ORANGE = LOOKS.classic.orange;
export let GOLD = LOOKS.classic.gold;
export let LILAC = LOOKS.classic.lilac;
export let BLUE = LOOKS.classic.blue;
export const applyLook = () => {
  ({ orange: ORANGE, gold: GOLD, lilac: LILAC, blue: BLUE } = LOOKS[shared("lcars.look")] ?? LOOKS.classic);
};
export const INK = "#000000";

export const pill = (id, color, text, onClick) =>
  // DIN Condensed draws high in its line box, hence the top padding.
  div().id(id).px(12).pt(3).h(24).flex_none().rounded(12).bg(color).text_color(INK)
    .flex().items_center().justify_center().cursor_pointer().hover((s) => s.opacity(0.8))
    .on_click(onClick).child(text);

// A helper has no pane: peek at it over the tab. A subagent has no terminal at all: go to its parent.
export const jump = (a) => (a.subagent ? run("pane.focus", { terminal: a.parent })
  : run(a.helper ? "terminal.peek" : "pane.focus", { terminal: a.address }));

export const nameOf = (a) =>
  a.pane_name || (a.title || "").replace(/^[^\p{L}\p{N}~/[(]+/u, "") || a.name || a.template || a.program?.name || a.address;

// Every list of agents follows the order picked on the crew column.
export const inOrder = (rows) => sortCrew(withProject(rows), shared("lcars.sort") ?? ["urgent"],
  { order: shared("lcars.order"), context: shared("lcars.sense")?.context, lastUsed: shared("lcars.used"), name: nameOf });

// The folder of the focused pane, and the machine it is on.
export function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const cwd = pane?.cwd || f?.cwd || space?.folder;
  return { cwd, on, space: space?.id, key: JSON.stringify([on, cwd]) };
}

export const openView = (role, more = {}, size = { width: 0.6, height: 0.7 }) =>
  openOverlay({ mod: "lcars", props: { role, ...more }, kind: "dialog", frame: "none", ...size });

// A blocked agent's live terminal over whatever you're doing.
export const openReply = (a) => openOverlay({
  kind: "dialog", width: 0.7, height: 0.7,
  layout: {
    type: "column",
    children: [
      { type: "block", size: { px: 34 }, content: { mod: "lcars", props: { role: "replybar", address: a.address } } },
      { type: "block", content: { terminal: a.address } },
    ],
  },
});

// Docked in the layout there is no dialog, so nothing to close.
export const close = () => { if (props().role !== "top") closeOverlay(props().overlay); };

// Faint line art behind a panel: give the panel `relative()` and add this first.
// The image itself is absolute so its height follows the panel, not its own aspect ratio.
export const art = (name) => image(`mods/lcars/art/${name}.png`).absolute().top(0).left(0).w_full().h_full();

// Which drawing sits behind which view, by the first word of its title.
const ART = { MAP: "chartwide", WALL: "side", BOARD: "orbit", TIMELINE: "orbit", FIND: "chart", SETTINGS: "core",
  PULL: "core", COMMITS: "side", COMMIT: "side", WORKTREES: "planet", MESSAGE: "planet" };

// Orange title bar with a close button around `body`.
export function frame(title, body, tools = [], onClose = close) {
  const t = theme();
  return v_flex().size_full().relative().bg(INK).border(2).border_color(ORANGE).rounded(16).p(10).gap(8)
    .text_size(14).text_color(t.foreground)
    .child(art(ART[title.split(" ")[0]] ?? "side"))
    .child(h_flex().flex_none().h(30).gap(6).items_center()
      .child(div().flex_1().min_w(0).h_full().px(14).flex().items_center().rounded_tl(16).bg(ORANGE).text_color(INK)
        .text_size(18).child(title))
      .children(tools)
      .child(pill("close", LILAC, "CLOSE", () => onClose())))
    .child(body);
}
