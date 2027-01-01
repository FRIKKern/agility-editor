// The box an open text is written in, as it looks and what it is called.
import { formattedBox } from './formatted-box.js';
import { sampleBox } from './sample-words.js';
export { COMPOSING, markComposing } from './composing.js';
export { fromLine, marksFor, toLine } from './formats.js';
export { drawSample } from './sample-words.js';

// `text-wrap`: a line that is written breaks anew only when it gets too long itself, whatever the words round it do.
// Above the selected block's resize handles, whose 24 px press areas reach into the block (grid.js).
const BOX = 'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;background:none;'
  + 'font:inherit;line-height:inherit;letter-spacing:inherit;text-align:inherit;color:inherit;resize:none;'
  + 'overflow:hidden;text-wrap:wrap;field-sizing:content;cursor:text;position:relative;z-index:1;--ui-ring:transparent';
// A textarea breaks its lines so, and can always be marked. The canvas says that its words can't.
const LIKE = ';white-space:pre-wrap;min-height:1lh;user-select:text;-webkit-user-select:text;outline-offset:0';

/** @param {HTMLElement} host the element whose words it stands for @param {import('./text-edit.js').TextEdit} edit
 * @param {string} words @param {import('./written-steps.js').Steps} steps what is written in it
 * @param {boolean} formatted whether it has marks, and a box of its own kind */
export function textBox(host, edit, words, steps, formatted) {
  const { multiline, label } = edit;
  const doc = host.ownerDocument;
  const box = formatted ? formattedBox(doc, steps) : /** @type {HTMLTextAreaElement} */ (doc.createElement('textarea'));
  box.dataset.slot = 'agility-text';
  if (edit.continuation) box.dataset.draft = ''; // no block of its own yet (element/back-to-text.js)
  box.dir = 'auto';
  if (!formatted) box.value = words;
  if (!edit.sample && !edit.words && host.localName !== 'figure') box.placeholder = host.textContent ?? '';
  box.rows = multiline ? 2 : 1;
  box.spellcheck = true;
  box.setAttribute('aria-label', edit.field ? label : `${label} text`);
  const shortcuts = multiline ? 'Meta+Enter Control+Enter Escape' : 'Enter Escape';
  box.setAttribute('aria-keyshortcuts', (edit.paragraph ? 'Enter Shift+Enter ' : '') + shortcuts
    + (edit.paragraph ? ' Meta+B Control+B Meta+I Control+I Meta+K Control+K' : ''));
  box.style.cssText = formatted ? BOX + LIKE : BOX;
  if (edit.sample) sampleBox(box, edit.sample, host);
  return box;
}
