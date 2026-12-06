// Feel checks for the page laws of Agility's own (STRESS-1, MOTION-1). Recorded measurements only.
const list = (data, key) => {
  if (!Array.isArray(data?.[key]) || data[key].length === 0) throw new Error(`no ${key} recorded`);
  return data[key];
};
const KEYS = ["x", "y", "w", "h", "content_w", "content_h"];
const box = (b) => typeof b?.id === "string" && KEYS.every((k) => Number.isFinite(b[k]));
// The stress set from the plan's polish contract: every case must be recorded.
const STRESS = ["text+40%", "heading-3x", "rtl", "zoom-200", "missing-image"];
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const PAGE = {
  // Under every stress case: no clipped content, no overlap of blocks not pinned to overlap, no sideways scroll.
  "stress-holds"(data) {
    const cases = list(data, "cases");
    const named = new Set(cases.map((c) => c.name));
    const missing = STRESS.filter((n) => !named.has(n));
    if (missing.length) return [`stress cases missing: ${missing.join(", ")}`];
    return cases.flatMap((c, i) => {
      const name = c.name ?? i;
      if (!Number.isFinite(c.viewport_w) || !Number.isFinite(c.scroll_w)) {
        throw new Error(`case ${name}: no viewport_w or scroll_w`);
      }
      const boxes = list(c, "boxes");
      if (!boxes.every(box)) throw new Error(`case ${name}: a box without id, x, y, w, h and content sizes`);
      const out = [];
      if (c.viewport_w !== 320) out.push(`case ${name}: recorded at ${c.viewport_w} px, the law is read at 320`);
      if (c.scroll_w > c.viewport_w) out.push(`case ${name}: scrolls sideways (${c.scroll_w} > ${c.viewport_w})`);
      boxes.forEach((b, j) => {
        if (b.content_w > b.w || b.content_h > b.h) out.push(`case ${name}: ${b.id} is clipped`);
        for (const o of boxes.slice(j + 1)) {
          const pinned = (b.pinned_with ?? []).includes(o.id) || (o.pinned_with ?? []).includes(b.id);
          if (!pinned && overlap(b, o)) out.push(`case ${name}: ${b.id} overlaps ${o.id}`);
        }
      });
      return out;
    });
  },
  // Under reduced motion nothing animates: no sampled frame shows a value between the start and the end.
  "reduced-motion-still"(data) {
    return list(data, "transitions").flatMap((t, i) => {
      if (t.reduced_motion !== true) throw new Error(`transition ${t.name ?? i}: not recorded under reduced motion`);
      const frames = list(t, "frames");
      if (frames.length < 2) throw new Error(`transition ${t.name ?? i}: fewer than two frames sampled`);
      if (!frames.every((f) => Number.isFinite(f.progress))) {
        throw new Error(`transition ${t.name ?? i}: a frame without progress`);
      }
      if (frames.some((f) => f.progress < 0 || f.progress > 1)) {
        return [`transition ${t.name ?? i}: overshoots outside 0..1`];
      }
      const moving = frames.filter((f) => f.progress > 0 && f.progress < 1).length;
      return moving ? [`transition ${t.name ?? i}: ${moving} frames in motion under reduced motion`] : [];
    });
  },
};
