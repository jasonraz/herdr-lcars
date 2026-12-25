// The bar over a blocked agent's terminal. Closes itself once the question is answered.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, props } from "herdr";
import { ORANGE, INK, LILAC, pill, nameOf, jump, close } from "./ui.js";

export class ReplyBar {
  constructor(cx) {
    cx.timer.every(500, () => {
      const status = agents().find((x) => x.address === props().address)?.status;
      if (status === "blocked") this.asked = true;
      else if (this.asked && !this.closed) { this.closed = true; close(); }
    });
  }

  render() {
    const a = agents().find((x) => x.address === props().address);
    return h_flex().size_full().px(10).gap(8).items_center().bg(ORANGE).text_color(INK).text_size(16)
      .child(div().flex_1().min_w(0).truncate().child(a ? `ANSWERING ${nameOf(a).toUpperCase()} · ${a.space_name.toUpperCase()}` : "AGENT GONE"))
      .when(Boolean(a), (el) => el.child(pill("go", "#ffcc66", "GO TO IT", () => { close(); jump(a); })))
      .child(pill("close", LILAC, "CLOSE", () => close()));
  }
}
