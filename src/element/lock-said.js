// A host can lock the page while the author has words in an open text or form (docs/TEXT-OWNER.md, "Host sets
// `readOnly`"). The bar then says so, and that the words are still there, for as long as both are true. The panel's
// fields say it themselves (../chrome/block-inspector-kept.js).
import { wordsLine } from '../chrome/form-said.js';
import { lockedNotice } from '../chrome/inspector-notice.js';
import { shortOf } from '../chrome/said-fit.js';

/** @param {HTMLElement} editor @param {() => '' | 'text' | 'form'} where the words are that the page hasn't got
 * @returns {{ look: () => void, stop: () => void }} `look`: they may have come or gone */
export function followLock(editor, where) {
  /** @type {ReturnType<typeof wordsLine>} */ let line = null;
  let told = '';
  function look() {
    const place = editor.hasAttribute('readonly') ? where() : '';
    if (place === told) return;
    told = place;
    const words = place && lockedNotice(place);
    line ??= words ? wordsLine(editor, () => { told = ''; }) : null;
    line?.(words, shortOf(words));
  }
  const observer = new (editor.ownerDocument.defaultView.MutationObserver)(look);
  observer.observe(editor, { attributes: true, attributeFilter: ['readonly'] });
  return { look, stop: () => observer.disconnect() };
}
