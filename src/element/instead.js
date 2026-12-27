// What an app can do instead of a step contract 0.2 can't take back: added to the refusal's technical text, when it
// would go in. The author's panel has its own words (../chrome/picture-said.js).
import { hasText } from '../model/block-words.js';
import { applyBlockPatch } from '../ops/patch-block.js';

/** Fails for a step that is wrong in another way too: then there is nothing to say.
 * @param {any} error @param {{ section?: any, op?: any }} step the one refused, and the page before it
 * @param {(section: any, plan: any[]) => unknown} prepare throws for a plan that wouldn't go in */
export function addInstead(error, { section, op }, prepare) {
  if (!error?.technical || !op?.set) return;
  const { id, set } = op, { blocks } = section, at = blocks.findIndex((/** @type {any} */ each) => each.id === id);
  const fresh = `${blocks.map((/** @type {any} */ each) => each.id).join('')}+`, old = blocks[at];
  const add = (/** @type {any} */ block) => ({ op: 'insert-after', afterId: id, block: { ...block, id: fresh } });
  const offer = (/** @type {string} */ words, /** @type {any[]} */ ...plan) => {
    try { prepare(section, plan); } catch { return; }
    error.technical += `${error.technical.includes('. Instead, ') ? ' Or ' : '. Instead, '}${words}`;
  };
  const made = /** @type {any} */ (applyBlockPatch(section, op).section.blocks[at]);
  if (old.type === 'heading' && 'anchor' in set && (old.anchor === undefined || made.anchor === undefined)) {
    const pins = Object.entries(section.layout.frames).filter(([, { places }]) => places && Object.hasOwn(places, id))
      .map(([frame, { pin = null, places }]) => ({ op: 'pin-frame', frame, pin, places: Object.fromEntries(
        Object.entries(places).map(([key, place]) => [key === id ? fresh : key, place])) }));
    offer('send these ops in one call: insert-after with a new heading after this one, with an id of its own and the '
      + 'fields this one should have;' + (pins.length ? ' pin-frame for each frame with a place for this heading, with '
        + 'the pin (or null) and the places it has, but the new id for this one;' : '')
      + (at ? '' : ' move-block with the section’s id, that puts the new one at 0;') + ' remove-block for this one.',
    add(made), ...pins, ...(at ? [] : [{ op: 'move-block', section: section.id, id: fresh, to: 0 }]),
    { op: 'remove-block', id });
  } else if (['figure', 'image'].includes(old.type) && !hasText(old.src) && hasText(set.src)) {
    offer('send it again without the width and height that the block has no key for.', { ...op, set: Object.fromEntries(
      Object.entries(set).filter(([key]) => !['width', 'height'].includes(key) || old[key] !== undefined)) });
    offer(`send insert-after with a new block of type ${old.type}, with an id of its own and the fields of this patch.`,
      add({ type: old.type, ...set }));
  }
}
