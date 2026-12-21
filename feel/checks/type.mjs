// TYPE-1. Each row is one window width. The browser supplies the computed CSS pixels before and after
// substituting distinct sizes for the five skin tokens, the longest body line and boxes at 200% text.
// The little recordings in corpus and plants exercise the same check without a browser.
import { PAGE } from './page.mjs';

export const WIDTHS = [320, 390, 768, 1280, 1440];
export const LEVELS = ['body', 'h4', 'h3', 'h2', 'h1'];
export const PROBES = [19, 23, 29, 37, 43];

function vector(values) {
  return Array.isArray(values) && values.length === LEVELS.length &&
    LEVELS.every((_, i) => Number.isFinite(values[i]) && values[i] > 0);
}

function stress({ root, scroll, boxes }, width) {
  if (root !== 32 || !Number.isFinite(scroll) || scroll < width || !Array.isArray(boxes) || !boxes.length) {
    throw new Error(width + ': missing 200% measurement');
  }
  const out = scroll > width ? [width + ': sideways scroll at 200%'] : [];
  const ids = new Set();
  for (const [i, box] of boxes.entries()) {
    const [id, x, y, w, h, contentW, contentH] = box;
    if (typeof id !== 'string' || !id || ids.has(id) || box.length !== 7 || !box.slice(1).every(Number.isFinite)
      || w <= 0 || h <= 0 || contentW <= 0 || contentH <= 0) throw new Error(width + ': invalid box');
    ids.add(id);
    if (contentW > w || contentH > h || x < 0 || x + w > width) out.push(width + ': clipped ' + id);
    for (const [other, left, top, wide, tall] of boxes.slice(0, i)) {
      if (x < left + wide && left < x + w && y < top + tall && top < y + h) {
        out.push(width + ': ' + id + ' overlaps ' + other);
      }
    }
  }
  return out;
}

// Keep the unchanged pages at five widths as well as STRESS-1 at its 320 window pixels.
// Browser zoom is an independent stressor on top of the doubled standard text size.
function stressSuite(readings) {
  const sources = ['s1', 'letter'];
  if (!Array.isArray(readings) || readings.length !== sources.length ||
    sources.some((id, i) => readings[i]?.id !== id)) throw new Error('missing STRESS-1 corpus at 200%');
  return readings.flatMap(({ id, cases }) => {
    if (!Array.isArray(cases) || cases.length !== 5 ||
      cases.some((c) => c.root !== 32 || c.body !== 32 || c.scale !== (c.name === 'zoom-200' ? 2 : 1))) {
      throw new Error(id + ': incomplete STRESS-1 at 200%');
    }
    return PAGE['stress-holds']({ cases }).map((defect) => id + ': ' + defect);
  });
}

export function fluidType({ rows, readings }) {
  if (!Array.isArray(rows) || rows.length !== WIDTHS.length ||
    WIDTHS.some((w, i) => rows[i]?.width !== w)) throw new Error('TYPE-1 needs all five widths in order');
  const out = stressSuite(readings);
  for (const [i, { width, sizes, probes, longest, large }] of rows.entries()) {
    if (!vector(sizes) || !vector(probes) || !Number.isInteger(longest) || longest < 1 || !large) {
      throw new Error(width + ': incomplete type measurement');
    }
    for (const [j, name] of LEVELS.entries()) {
      if (probes[j] !== PROBES[j]) out.push(width + ': ' + name + ' ignores its skin token');
      if (i && sizes[j] < rows[i - 1].sizes[j]) out.push(width + ': ' + name + ' shrank');
      // Compare by multiplication so an exact 10% step is accepted.
      if (j && sizes[j] * 10 < sizes[j - 1] * 11) out.push(width + ': ' + name + ' below 1.1x ' + LEVELS[j - 1]);
      if (i === WIDTHS.length - 1 && j >= 3 && sizes[j] * 10 < rows[0].sizes[j] * 11) {
        out.push(name + ' grew less than 10%');
      }
    }
    if (sizes[0] < 16) out.push(width + ': body below 16px');
    if (longest > 80) out.push(width + ': body line over 80 characters');
    out.push(...stress(large, width));
  }
  return out;
}
