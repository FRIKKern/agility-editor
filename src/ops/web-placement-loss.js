/** @param {unknown} value @param {PropertyKey} key */
function own(value, key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** The frame Terminal projects by default and both surfaces use to check Web placement.
 * @param {unknown} section @returns {string | undefined}
 */
export function referenceFrame(section) {
  const layout = own(section, 'layout');
  const frames = own(layout, 'mode') === 'place' ? own(layout, 'frames') : undefined;
  return frames && typeof frames === 'object'
    ? Object.keys(frames).find((name) => own(own(frames, name), 'ref') === true) : undefined;
}

/** First Web block with a neighbor on a shared row in a separate column range.
 * @param {unknown} frame @param {unknown[]} blocks
 */
function firstSideBySideBlock(frame, blocks) {
  const cols = own(frame, 'cols');
  const places = own(frame, 'places');
  if (!Number.isSafeInteger(cols) || cols < 1 || !places) return undefined;
  const placed = Array.from({ length: blocks.length }, (_, index) => own(own(blocks, index), 'id')).flatMap((id) => {
    if (typeof id !== 'string' || !id.trim()) return [];
    const area = own(own(places, id), 'area');
    if (!Array.isArray(area) || area.length !== 4 ||
      ![...area].every((line) => Number.isSafeInteger(line) && line >= 1)) return [];
    const [top, left, bottom, right] = area;
    return top < bottom && left < right && right <= cols + 1 ? [{ id, top, left, bottom, right }] : [];
  });
  placed.sort((a, b) => a.top - b.top || a.left - b.left);
  return placed.find((a) => placed.some((b) => a.top < b.bottom && b.top < a.bottom &&
    (a.right <= b.left || b.right <= a.left)))?.id;
}

/** The placement lost when side-by-side Web blocks become a single-column stack. @param {unknown} section */
export function webPlacementLoss(section) {
  const frame = referenceFrame(section);
  const blocks = own(section, 'blocks');
  if (frame === undefined || !Array.isArray(blocks)) return undefined;
  const frames = own(own(section, 'layout'), 'frames');
  const blockId = firstSideBySideBlock(own(frames, frame), blocks);
  if (blockId === undefined) return undefined;
  return { path: 'layout', reason: 'Web placement becomes a single-column stack.', blockId };
}
