// Feel checks for the grid laws restated from Fluid Editor's fitted rules (SNAP-2, ROW-1, ROW-2, SCROLL-1). Each
// reads recorded measurements only and returns the defects it found; [] means the data holds the law.
const list = (data, key) => {
  if (!Array.isArray(data?.[key]) || data[key].length === 0) throw new Error(`no ${key} recorded`);
  return data[key];
};
const num = (v, what) => {
  if (!Number.isFinite(v)) throw new Error(`${what} is not a number`);
  return v;
};

export const GEOMETRY = {
  // A dragged edge lands on the grid line nearest the pointer: never more than half the track it crossed away.
  "snap-nearest"(data) {
    return list(data, "cases").flatMap((c, i) => {
      const lines = list(c, "lines").map((x) => num(x, `case ${i} line`));
      const p = num(c.pointer_x, `case ${i} pointer_x`);
      const at = lines[num(c.landed, `case ${i} landed`) - 1];
      if (at === undefined) return [`case ${c.name ?? i}: landed on line ${c.landed}, which the grid does not have`];
      const best = Math.min(...lines.map((x) => Math.abs(x - p)));
      const off = Math.abs(at - p);
      return off - best > 0.5 ? [`case ${c.name ?? i}: landed ${off} px away, nearest is ${best}`] : [];
    });
  },
  // Normalizing at the start of a drag makes every row the same pitch (within half a pixel).
  "rows-uniform"(data) {
    return list(data, "drags").flatMap((d, i) => {
      const rows = list(d, "rows_after_normalize").map((h) => num(h, `drag ${i} row`));
      const spread = Math.max(...rows) - Math.min(...rows);
      return spread > 0.5 ? [`drag ${d.name ?? i}: rows differ by ${spread} px after normalizing`] : [];
    });
  },
  // A vertical drag of d pixels moves sign(d) * max(0, round((|d| - gap / 2) / pitch)) rows.
  "rows-from-pixels"(data) {
    return list(data, "moves").flatMap((m, i) => {
      const d = num(m.d, `move ${i} d`), pitch = num(m.pitch, `move ${i} pitch`), gap = num(m.gap, `move ${i} gap`);
      if (pitch <= 0) throw new Error(`move ${i}: pitch must be above 0`);
      const want = Math.sign(d) * Math.max(0, Math.round((Math.abs(d) - gap / 2) / pitch)) || 0;
      const rows = num(m.rows, `move ${i} rows`);
      return rows !== want ? [`move ${m.name ?? i}: moved ${rows} rows, the rule says ${want}`] : [];
    });
  },
  // The canvas scrolls during a drag only while the pointer is within the edge zone of the viewport.
  "scroll-at-edges"(data, law) {
    const zone = num(law.threshold?.edge_px, "law threshold.edge_px");
    return list(data, "samples").flatMap((s, i) => {
      const y = num(s.pointer_y, `sample ${i} pointer_y`), h = num(s.viewport_h, `sample ${i} viewport_h`);
      const near = y <= zone || y >= h - zone;
      if (typeof s.scrolled !== "boolean") throw new Error(`sample ${i}: scrolled is not true or false`);
      const from = Math.min(y, h - y);
      if (s.scrolled && !near) return [`sample ${s.name ?? i}: scrolled with the pointer ${from} px from the edge`];
      if (!s.scrolled && near) return [`sample ${s.name ?? i}: did not scroll with the pointer in the edge zone`];
      return [];
    });
  },
};
