// Which blocks each judge law fails on, read from the same measured snapshot the judge grades (judge/judge.mjs).
// The judge only counts; this names the blocks. Each rule is the judge's own, so a named finding and the count never
// disagree. Laws with no block to name (the page scrolls sideways with no box past the edge, an incomplete
// measurement) come back without a block id.

/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */
/**
 * @typedef {{ law: string, blockId?: string, widths: number[], other?: string, level?: number, previous?: number,
 *   ratio?: number, min?: number, reason?: 'text-mismatch' | 'timeout' | 'unknown',
 *   kind?: 'squeezed' | 'clipped' | 'sideways' | 'unmeasured', drawn?: number, span?: number }} ProofFinding
 */

const WORDS = /[\p{L}\p{N}]/u;
const isText = (/** @type {{ kind?: string }} */ b) => b.kind === 'heading' || b.kind === 'text';
const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const contains = (r, b) => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const channel = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** @param {unknown} value */
function luminance(value) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value ?? ''));
  if (!m) return null;
  const n = parseInt(m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** The images the judge's missing-alt law fails on. @param {readonly Record<string, any>[]} measured */
export function missingAltBlockIds(measured) {
  return measured.filter(({ kind, decorative, alt }) =>
    kind === 'image' && decorative !== true && !WORDS.test(String(alt ?? ''))).map(({ id }) => id);
}

/**
 * The named findings of a measured snapshot, one per law and block, with the widths each was seen at.
 * @param {Record<string, any>} snapshot
 * @returns {ProofFinding[]}
 */
export function proofFindings(snapshot) {
  /** @type {Map<string, ProofFinding>} */ const found = new Map();
  /** @param {string} law @param {string | undefined} blockId @param {number} [width] @param {object} [extra] */
  const add = (law, blockId, width, extra = {}) => {
    const key = `${law}\n${blockId ?? ''}`;
    const finding = found.get(key) ?? { law, ...(blockId !== undefined && { blockId }), widths: [], ...extra };
    if (width !== undefined && !finding.widths.includes(width)) finding.widths.push(width);
    found.set(key, finding);
  };
  const list = Array.isArray(snapshot?.blocks) ? snapshot.blocks : [];
  const blocks = new Map(list.map((b) => [b.id, b]));
  const pinned = (a, b) => [[a, b], [b, a]].some(([x, y]) => (blocks.get(x)?.pinned_with ?? []).includes(y));

  for (const widths of Object.values(snapshot?.frames ?? {})) {
    for (const [key, m] of Object.entries(widths ?? {})) {
      if (!m) continue;
      const width = Number(key);
      /** @type {(Rect & { block: string, [key: string]: any })[]} */ const boxes = m.boxes ?? [];
      if (Number.isFinite(m.scroll_w) && m.scroll_w > width) {
        const past = boxes.filter((box) => box.x + box.w > width);
        for (const box of past) add('horizontal-scroll', box.block, width);
        if (!past.length) add('horizontal-scroll', undefined, width);
      }
      boxes.forEach((box, i) => {
        const block = blocks.get(box.block) ?? {};
        if (box.content_w > box.w || box.content_h > box.h) add('clipped-text', box.block, width);
        const section = m.sections?.[block.section];
        if (!section || !contains(section, box)) add('box-outside-section', box.block, width);
        if (block.focal && box.crop && !inside(block.focal, box.crop)) add('focal-outside-crop', box.block, width);
        for (const other of boxes.slice(i + 1)) {
          if (!pinned(box.block, other.block) && overlaps(box, other)) {
            add('overlap', box.block, width, { other: other.block });
          }
        }
      });
    }
  }
  if (!Object.values(snapshot?.frames ?? {}).some((widths) => widths?.[320])) add('horizontal-scroll', undefined);

  let previous = 0;
  for (const h of list.filter((b) => b.kind === 'heading')) {
    if (!Number.isInteger(h.level) || h.level < 1 || h.level > 6) continue;
    if (h.level > previous + 1) add('skipped-heading-level', h.id, undefined, { level: h.level, previous });
    if (!WORDS.test(String(h.text ?? ''))) add('empty-heading', h.id);
    previous = h.level;
  }
  for (const id of missingAltBlockIds(list)) add('missing-alt', id);

  const reading = Array.isArray(snapshot?.reading_order) ? snapshot.reading_order : [];
  const at = list.findIndex((b, i) => reading[i] !== b.id);
  if (at >= 0 || reading.length !== list.length) add('reading-order', list[at]?.id);

  for (const { fg, bg, where, large, min: own } of snapshot?.colors ?? []) {
    const [a, b] = [luminance(fg), luminance(bg)];
    if (a === null || b === null) continue;
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const min = Math.max(own ?? 0, large ? 4.5 : 7);
    if (ratio < min) {
      add('contrast', where ? String(where) : undefined, undefined, { ratio: Math.round(ratio * 100) / 100, min });
    }
  }
  return [...found.values()].map((finding) => ({ ...finding, widths: finding.widths.sort((x, y) => x - y) }));
}
