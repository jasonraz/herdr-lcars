// Pure: splits a file with merge markers, and puts it back with a side chosen for each.

// A side that already holds such a line could pass for git's own marker.
export const hasMarkers = (text) => /^(<{7}|\|{7}|={7}|>{7})( |\r?$)/m.test(text);

// Parts are {text} or {ours, theirs}; null when the markers don't pair up.
export function parseConflicts(text) {
  const parts = [];
  let plain = "", conflict = null, side = null;
  for (const line of text.split(/(?<=\n)/)) {
    if (/^<{7}( |\r?\n|$)/.test(line)) {
      if (conflict) return null;
      if (plain) parts.push({ text: plain });
      plain = ""; conflict = { ours: "", theirs: "" }; side = "ours";
    } else if (conflict && /^\|{7}( |\r?\n|$)/.test(line)) { if (side !== "ours") return null; side = "base"; }
    else if (conflict && /^={7}\r?\n?$/.test(line)) { if (side === "theirs") return null; side = "theirs"; }
    else if (conflict && /^>{7}( |\r?\n|$)/.test(line)) {
      if (side !== "theirs") return null;
      parts.push(conflict); conflict = null;
    } else if (conflict) { if (side !== "base") conflict[side] += line; }
    else plain += line;
  }
  if (conflict) return null;
  if (plain) parts.push({ text: plain });
  return parts;
}

// `picks` holds "ours", "theirs" or "both" per conflict; null until every one has a pick.
export function resolveConflicts(parts, picks) {
  let n = 0, out = "";
  for (const p of parts) {
    if ("text" in p) { out += p.text; continue; }
    const pick = picks[n++];
    if (!pick) return null;
    out += pick === "both" ? p.ours + p.theirs : p[pick];
  }
  return out;
}
