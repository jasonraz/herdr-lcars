// The panel above the terminals: the star map or the wall, whichever was picked.

import { run, shared, setShared } from "herdr";
import { StarMap } from "./map.js";
import { Wall } from "./wall.js";

export const topView = () => shared("lcars.top") ?? "map";

export const hideTop = () => { setShared("lcars.top", "off"); run("layout.hide", { id: "top" }); };

// Pressing the one already showing folds the panel away.
export function showTop(kind) {
  if (topView() === kind) return hideTop();
  setShared("lcars.top", kind);
  run("layout.show", { id: "top" });
}

export class Top {
  constructor(cx) {
    this.map = new StarMap(cx);
    this.wall = new Wall(cx);
  }

  render(cx) {
    return topView() === "wall" ? this.wall.render(cx) : this.map.render(cx);
  }
}
