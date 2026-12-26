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

/** @param {Document} doc @param {Element} group the fields of a picture @param {PicturePlace} place
 * @param {() => void} show what the panel says may be another now */
export function firstAlt(doc, group, place, show) {
  const page = picturePage(doc, group);
  /** What didn't go in, by the block's id. @type {Map<string, { words: string, says: string }>} */
  const out = new Map();

  /** Until the editor hears from the app, or for a while. */
  const wait = () => new Promise((/** @type {(value?: unknown) => void} */ done) => {
    const editor = doc.querySelector('bp-agility'), names = ['bp-agility:ops', 'bp-agility:error'];
    const over = () => {
      for (const name of names) editor?.removeEventListener(name, over);
      done();
    };
    for (const name of names) editor?.addEventListener(name, over);
    doc.defaultView?.setTimeout(over, ASK);
  });

  return {
    /** Sends a patch from the panel. @param {Patch} patch @param {() => unknown} run @returns {unknown} */
    send({ id, set }, run) {
      const block = place.find(id), words = cleanWords(String(set.alt ?? '')), mark = page.mark();
      if (!block || !filled(words) || filled(block.alt)) return run();
      const mine = (/** @type {any[]} */ ops) =>
        ops.some((op) => op.id === id && (op.patch ?? op.set)?.alt === set.alt);
      out.delete(id);
      const { taken, no, late } = page.sends(run, wait, mine);
      // Without a picture it waits for one, and goes in with it.
      if (!taken) out.set(id, { words, says: no?.technical && filled(block.src) ? ALT_NEVER : ALT_NOT_IN });
      void late?.then((yes) => {
        const now = page.mark() === mark && !yes ? place.find(id) : null;
        if (!now || now.alt === set.alt) return;
        out.set(id, { words, says: ALT_NOT_IN });
        place.back(now, set);
        show();
      });
      show();
      return taken;
    },
    /** What to say under the field, where `words` stand. @param {string | undefined} id @param {string} words */
    says(id, words) {
      const last = out.get(id ?? '');
      return last?.words === cleanWords(words) ? last.says : '';
    },
    forget: () => out.clear(),
  };
}
