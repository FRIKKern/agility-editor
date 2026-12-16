// Check page's pass at 200 % text: /live measured with the browser's text at 32 px (measureLarge in proof-canvas.mjs)
// at 960 px (Compact) and at 1544 px, just past 48em of 32 px text (1536), where Wide starts. It finds a block
// squeezed narrower than the columns its frame gives it, words that run past their block, and a page that scrolls
// sideways. #541 put every block in Compact's 8 of Wide's 24 columns there, and Check page, measuring only at 16 px
// text, never saw it.
import { effectiveFrame, frameAt, resolvePlaces } from '../../src/canvas/frames.js';

/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {import('../../src/core/proof-findings.js').ProofFinding} ProofFinding */

export const LARGE_LAW = 'large-text';
export const LARGE_PX = 32;
export const LARGE_FRAMES = [{ name: 'large', w: 960, h: 900 }, { name: 'large', w: 1544, h: 900 }];
// A block's cell under 90 % of its columns, or under one column, is squeezed (#547's bar).
const SHARE = 0.9;

/** Each block's columns in a frame, as /live places them: its area, or a full row. @param {Section} section */
function spans(section, name) {
  const cols = frameAt(section, effectiveFrame(section, name))?.cols;
  const places = resolvePlaces(section, name);
  return {
    cols, of: (/** @type {string} */ id) => {
      const area = Object.hasOwn(places, id) ? places[id]?.area : undefined;
      return Array.isArray(area) ? [area[1], area[3]] : [1, cols + 1];
    },
  };
}

/**
 * The large-text findings of a snapshot measured by measureLarge: squeezed (with drawn and span, px), clipped,
 * sideways, or unmeasured when the text size didn't take or the section's columns couldn't be read.
 * @param {Record<string, any>} snapshot @param {Section} section @returns {ProofFinding[]}
 */
export function largeTextFindings(snapshot, section) {
  /** @type {Map<string, ProofFinding & Record<string, any>>} */ const found = new Map();
  const add = (kind, blockId, width, extra = {}, key = `${kind}\n${blockId ?? ''}`) => {
    const finding = found.get(key) ?? { law: LARGE_LAW, kind, ...(blockId !== undefined && { blockId }), widths: [],
      ...extra };
    if (!finding.widths.includes(width)) finding.widths.push(width);
    found.set(key, finding);
  };
  const frames = ['compact', 'wide'].map((name) => spans(section, name));
  for (const { w: width } of LARGE_FRAMES) {
    const m = snapshot?.frames?.large?.[width];
    if (!m || m.root_px !== LARGE_PX || !Number.isFinite(m.scroll_w)) { add('unmeasured', undefined, width); continue; }
    /** @type {Record<string, any>[]} */ const boxes = m.boxes ?? [];
    if (m.scroll_w > width) {
      const past = boxes.filter((box) => box.x + box.w > width);
      for (const box of past) add('sideways', box.block, width);
      if (!past.length) add('sideways', undefined, width);
    }
    for (const box of boxes) if (box.content_w > box.w || box.content_h > box.h) add('clipped', box.block, width);
    // Only the section's own blocks have frame columns: the empty page's note has none to be squeezed out of.
    const placed = boxes.filter((box) => section.blocks.some(({ id }) => id === box.block));
    if (!placed.length) continue;
    const grid = m.columns?.[section.id];
    const tracks = grid?.tracks ?? [];
    // The frame the page drew is the one with as many columns; a block fits if it fits either such frame.
    const drawn = frames.filter(({ cols }) => cols === tracks.length);
    if (!drawn.length) { add('unmeasured', undefined, width); continue; }
    const column = Math.min(...tracks);
    for (const box of placed) {
      const cell = box.cell_w ?? box.w;
      const room = drawn.map(({ of }) => {
        const [left, right] = of(box.block);
        return tracks.slice(left - 1, right - 1).reduce((sum, t) => sum + t, 0) + grid.gap * (right - left - 1);
      });
      if (room.some((span) => cell >= span * SHARE && cell >= column - 0.5)) continue;
      add('squeezed', box.block, width, { drawn: Math.round(cell), span: Math.round(Math.max(...room)) },
        `squeezed\n${box.block}\n${width}`);
    }
  }
  return [...found.values()];
}

/** The pass as one more law on the judge's bundle: a finding blocks publishing, like sideways scroll does.
 * @template {{ laws: object[], status: string }} B @param {B} bundle @param {ProofFinding[]} findings @returns {B} */
export function withLargeText(bundle, findings) {
  const status = findings.length ? 'fail' : 'pass';
  const laws = [...bundle.laws, { id: LARGE_LAW, status, measured: findings.length, threshold: 0 }];
  return { ...bundle, laws, status: findings.length ? 'fail' : bundle.status };
}
