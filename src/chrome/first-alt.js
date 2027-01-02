// An alt text for a picture that has none, on its way into the page. The cursor goes there after a chosen file, so it
// is what most authors write first. When it can't go in, the panel says so under the field, also when an app says no
// after a while (`accept`), and the words are the author's to send again: in the field, or kept for their block.
import { cleanWords } from '../model/block-words.js';
import { picturePage } from './picture-page.js';
import { withShort } from './said-fit.js';

/** @typedef {import('./block-inspector.js').Patch} Patch */
/** @typedef {import('./picture-words.js').PicturePlace} PicturePlace */

export const ALT_NOT_IN = withShort('The alt text isn’t in the page. The words are still here. '
  + 'Press Enter in the field to try again.', 'Alt text not added. Press Enter there to try again.');
/** Contract 0.2 can't take the step back, now or later (../element/core-ops.js). */
export const ALT_NEVER = withShort('The alt text was not added: this block can’t be changed that way here. '
  + 'The words are still here.', 'Alt text not added: it can’t be changed here.');
/** How often to look for an answer that never came, in ms. */
const ASK = 200;

const filled = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim() !== '';
/** Where a page can hold a picture, or its alt text, outside `src` and `alt`. No first alt text goes in beside one
 * under contract 0.2 (../element/words-back.js). @param {import('../model/types.js').Block} block */
const elsewhere = (block) => ['child', 'content', 'binding'].some((key) => block[key] !== undefined);
/** Whether an alt text has no picture to wait for. @param {import('../model/types.js').Block} block */
export const hasPicture = (block) => filled(block.src) || elsewhere(block);

/** @param {Document} doc @param {Element} group the fields of a picture @param {PicturePlace} place
 * @param {() => void} show what the panel says may be another now */
export function firstAlt(doc, group, place, show) {
  const page = picturePage(doc, group);
  /** What didn't go in, by the block's id, and what to say of each text. @type {Map<string, Map<string, string>>} */
  const out = new Map();
  const missed = (/** @type {string} */ id, /** @type {string} */ words, /** @type {string} */ says) =>
    out.set(id, new Map(out.get(id)).set(words, says));
  /** Steps an app hasn't answered. `left`: what the author hasn't sent anew since, so older words never come back over
   * newer ones. @type {Set<{ id: string, left: Patch['set'] }>} */
  const going = new Set();

  /** Poll for a dropped first alt. A caption alone only watches for removal in the next step. */
  const wait = (poll) => new Promise((/** @type {(value?: unknown) => void} */ done) => {
    const editor = doc.querySelector('bp-agility'), names = ['bp-agility:ops', 'bp-agility:error'];
    const over = () => {
      for (const name of names) editor?.removeEventListener(name, over);
      done();
    };
    for (const name of names) editor?.addEventListener(name, over);
    if (poll) doc.defaultView?.setTimeout(over, ASK);
  });

  return {
    /** Sends a patch from the panel. A caption that contract 0.2 can't take waits in its field, and the first alt text
     * beside it goes in alone. @param {Patch} patch @param {(patch: Patch) => unknown} run
     * @returns {unknown} false: nothing was taken; 'caption': all but that */
    send(patch, run) {
      const { id, set } = patch, { alt } = set;
      const block = place.find(id), words = cleanWords(String(set.alt ?? '')), mark = page.mark();
      const first = filled(words) && !filled(block?.alt);
      if (!block || !first && !('caption' in set && ['figure', 'image'].includes(block.type))) return run(patch);
      const key = first ? 'alt' : 'caption';
      const job = { id, left: first ? { ...set } : { caption: set.caption } }, { left } = job;
      const mine = (/** @type {any[]} */ ops) =>
        ops.some((op) => op.id === id && (op.patch ?? op.set)?.[key] === set[key]);
      if (first) out.delete(id);
      const { taken, no, late } = page.sends(() => run(patch), () => wait(first), mine, id, () => {
        // Before wordsGone reads the fields, return these words to the old block, behind any newer ones.
        going.delete(job);
        if (page.mark() === mark && Object.keys(left).length) place.back(block, left);
      });
      if (late) going.add(job);
      if (!first) { void late?.then(() => going.delete(job)); return taken; }
      // Somebody else's alt text can have come since the panel read the block, or another page: they stand.
      const now = place.inPage(id) ?? block;
      if (!taken && no?.technical && filled(now.src) && !elsewhere(now) && !filled(now.alt) && page.mark() === mark
        && Object.keys(set).sort().join() === 'alt,caption')
        return this.send({ ...patch, set: { alt } }, run) === false ? false : 'caption';
      // Without a picture it waits for one, and goes in with it.
      if (!taken) missed(id, words, no?.technical && hasPicture(block) ? ALT_NEVER : ALT_NOT_IN);
      void late?.then((yes) => {
        if (!going.delete(job)) return;
        const now = page.mark() === mark && !yes ? place.find(id) : null;
        if (!now || now.alt === set.alt || !Object.keys(left).length) return;
        if ('alt' in left) missed(id, words, ALT_NOT_IN);
        place.back(now, left);
        show();
      });
      show();
      return taken;
    },
    /** The editor took this from the author, here or with a chosen file. @param {Patch} patch */
    sent({ id, set }) {
      for (const job of going) if (job.id === id) for (const key of Object.keys(set)) {
        if (set[key] !== job.left[key]) delete job.left[key];
      }
    },
    /** What to say under the field, where `words` stand. @param {string | undefined} id @param {string} words */
    says(id, words) {
      return out.get(id ?? '')?.get(cleanWords(words)) ?? '';
    },
    forget: () => out.clear(),
  };
}
