import { isPassage } from '../model/passage.js';

export const canCut = block => block?.type === 'paragraph' && !block.binding && isPassage(block.text);
/** @typedef {import('./patch-block.js').PatchBlockOp} Patch */
/** @typedef {import('./place.js').PlaceOp} Place */
/** @returns {Patch} */
const patch = (id, text) => ({ op: 'patch-block', id, set: { text } });
/** @returns {Place} */
const place = (frame, id, area) => ({ op: 'place', frame, id, area });

// An attached cut opens exactly one auto-sized grid track in each pinned frame. The paragraph
// owns its trailing space, so the next line starts in the same place before and after the cut.
export function splitPassage(section, id, at, key) {
  const block = section.blocks.find(b => b.id === id);
  if (!canCut(block) || !Number.isInteger(at) || at < 1 || at >= block.text.blocks.length) return [];
  const slice = blocks => ({ ...block.text, blocks });
  /** @type {(Patch | Place | import('./insert-after.js').InsertAfterOp)[]} */
  const ops = [patch(id, slice(block.text.blocks.slice(0, at))),
    { op: 'insert-after', afterId: id,
      block: { id: key, type: 'paragraph', text: slice(block.text.blocks.slice(at)) } }];
  for (const name of Object.keys(section.layout.frames)) {
    const places = section.layout.frames[name].places;
    if (!places?.[id]) return [];
    const [, left, line, right] = places[id].area;
    for (const other of Object.keys(places)) {
      const [top, l, end, r] = places[other].area;
      if (top >= line) ops.push(place(name, other, [top + 1, l, end + 1, r]));
    }
    ops.push(place(name, key, [line, left, line + 1, right]));
  }
  return ops;
}

/** @returns {(Patch | import('./insert-after.js').RemoveBlockOp)[]} */
export function joinPassages(section, source, target, before) {
  const a = section.blocks.find(b => b.id === source), b = section.blocks.find(b => b.id === target);
  if (source === target || !canCut(a) || !canCut(b)) return [];
  const blocks = (before ? [a, b] : [b, a]).flatMap(block => block.text.blocks);
  return [patch(target, { ...b.text, blocks }), { op: 'remove-block', id: source }];
}

// Read across in document order. Compact stays exactly as cut. A local remove closes any
// vacated tracks on join. Moving side by side closes the vacated track here too.
export function columns(section, source, target) {
  const pair = section.blocks.filter(b => b.id === source || b.id === target);
  const places = section.layout.frames.wide.places;
  if (pair.length !== 2 || !pair.every(canCut)) return [];
  const [a, b] = pair.map(block => places[block.id].area);
  if (a[0] === b[0]) return [];
  const left = Math.min(a[1], b[1]), right = Math.max(a[3], b[3]);
  const top = Math.min(a[0], b[0]), middle = Math.floor((left + right) / 2);
  if (middle - left < 3) return [];
  return [place('wide', pair[0].id, [top, left, top + 1, middle]),
    place('wide', pair[1].id, [top, middle, top + 1, right])];
}
