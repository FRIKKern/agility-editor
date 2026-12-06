// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// Adapted: snapColumn's step rule restated as the SNAP-2 check over recorded grids; the other checks are our own.
// Feel checks for the grid laws restated from Fluid Editor's fitted rules (SNAP-2, ROW-1, ROW-2, GRAB-1). Each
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
  // A dragged edge steps to the next grid line only once the pointer has passed the middle of the track it crosses
  // plus the gap (an outer track's half is its width less the gap plus one pixel, halved), never beyond lo..hi.
  // Recomputed from the grid.
  "snap-step"(data) {
    return list(data, "grids").flatMap((g, gi) => {
      const cs = list(g, "col_start").map((x) => num(x, `grid ${gi} col_start`));
      const ce = list(g, "col_end").map((x) => num(x, `grid ${gi} col_end`));
      const cg = num(g.gap, `grid ${gi} gap`);
      const n = cs.length;
      // tracks ascend and the declared gap is the space between them
      const bad = (x, i) => ce[i] <= x || (i && Math.abs(x - ce[i - 1] - cg) > 0.5);
      if (ce.length !== n || cg < 0 || cs.some(bad)) {
        throw new Error(`grid ${gi}: tracks are not ascending, positive and gapped`);
      }
      const at = (l) => (l <= n ? cs[l - 1] : ce[n - 1] + cg);
      const half = (t) => (t === 1 || t === n ? (ce[t - 1] - cs[t - 1] - cg + 1) / 2 : (ce[t - 1] - cs[t - 1]) / 2);
      return list(g, "cases").flatMap((c, i) => {
        const [line, d, lo, hi] = [c.line, c.d, c.lo, c.hi].map((v) => num(v, `grid ${gi} case ${i}`));
        if (![line, lo, hi, c.landed].every(Number.isInteger)) {
          throw new Error(`grid ${gi} case ${i}: a line is not whole`);
        }
        if (!(lo >= 1 && hi <= n + 1 && lo <= line && line <= hi)) {
          throw new Error(`grid ${gi} case ${i}: line outside lo..hi`);
        }
        const p = at(line) + d;
        let l = line;
        while (l < hi && p >= at(l) + cg + half(l)) l++;
        while (l > lo && p <= at(l) - cg - half(l - 1)) l--;
        return num(c.landed, `grid ${gi} case ${i} landed`) !== l
          ? [`case ${c.name ?? i}: landed on line ${c.landed}, the step rule says ${l}`] : [];
      });
    });
  },
  // Normalizing at the start of a drag makes every row the same pitch (within half a pixel).
  "rows-uniform"(data) {
    return list(data, "drags").flatMap((d, i) => {
      const rows = list(d, "rows_after_normalize").map((h) => num(h, `drag ${i} row`));
      if (rows.length < 2 || rows.some((h) => h <= 0)) {
        throw new Error(`drag ${i}: fewer than two rows, or a row not above 0`);
      }
      const spread = Math.max(...rows) - Math.min(...rows);
      return spread > 0.5 ? [`drag ${d.name ?? i}: rows differ by ${spread} px after normalizing`] : [];
    });
  },
  // A vertical drag of d pixels moves sign(d) * max(0, round((|d| - gap / 2) / pitch)) rows.
  "rows-from-pixels"(data) {
    return list(data, "moves").flatMap((m, i) => {
      const d = num(m.d, `move ${i} d`), pitch = num(m.pitch, `move ${i} pitch`), gap = num(m.gap, `move ${i} gap`);
      if (pitch <= 0 || gap < 0) throw new Error(`move ${i}: pitch must be above 0 and gap at least 0`);
      const want = Math.sign(d) * Math.max(0, Math.round((Math.abs(d) - gap / 2) / pitch)) || 0;
      const rows = num(m.rows, `move ${i} rows`);
      return rows !== want ? [`move ${m.name ?? i}: moved ${rows} rows, the rule says ${want}`] : [];
    });
  },
  // The block keeps the offset between it and the pointer that it had at the press, for the whole drag.
  "grab-offset"(data) {
    return list(data, "drags").flatMap((d, i) => {
      const samples = list(d, "samples");
      if (!samples.every((s) => ["pointer_x", "pointer_y", "block_x", "block_y"].every((k) => Number.isFinite(s[k])))) {
        throw new Error(`drag ${d.name ?? i}: a sample without pointer and block positions`);
      }
      if (samples.length < 2) throw new Error(`drag ${d.name ?? i}: fewer than two samples`);
      const last = samples[samples.length - 1];
      if (last.pointer_x === samples[0].pointer_x && last.pointer_y === samples[0].pointer_y) {
        throw new Error(`drag ${d.name ?? i}: the pointer never moved`);
      }
      const [s0] = samples, dx = s0.block_x - s0.pointer_x, dy = s0.block_y - s0.pointer_y;
      const moved = (s) => Math.abs(s.block_x - s.pointer_x - dx) > 1 || Math.abs(s.block_y - s.pointer_y - dy) > 1;
      const off = samples.filter(moved);
      return off.length ? [`drag ${d.name ?? i}: the grab offset moved in ${off.length} samples`] : [];
    });
  },
};
