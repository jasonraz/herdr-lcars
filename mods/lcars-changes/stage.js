// Pure: what the index holds of a `git status --porcelain=v1` entry's two letters.
export function stageState(xy) {
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "conflict";
  if (xy[0] === " " || xy[0] === "?") return "none";
  return xy[1] === " " ? "all" : "part";
}
