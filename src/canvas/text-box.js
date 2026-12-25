// The box an open text is written in, as it looks and what it is called.
import { sampleBox } from './sample-words.js';

// `text-wrap`: a line that is written breaks anew only when it gets too long itself, whatever the words round it do.
// Above the selected block's resize handles, whose 24 px press areas reach into the block (grid.js).
const BOX = 'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;background:none;'
  + 'font:inherit;line-height:inherit;letter-spacing:inherit;text-align:inherit;color:inherit;resize:none;'
  + 'overflow:hidden;text-wrap:wrap;field-sizing:content;cursor:text;position:relative;z-index:1;--ui-ring:transparent';

/** @param {HTMLElement} host the element whose words it stands for @param {import('./text-edit.js').TextEdit} edit
 * @param {string} words */
export function textBox(host, edit, words) {
  const { multiline, label } = edit;
  const box = /** @type {HTMLTextAreaElement} */ (host.ownerDocument.createElement('textarea'));
  box.dataset.slot = 'agility-text';
  if (edit.continuation) box.dataset.draft = ''; // no block of its own yet (element/back-to-text.js)
  box.dir = 'auto';
  box.value = words;
  if (!edit.sample && !edit.words && host.localName !== 'figure') box.placeholder = host.textContent ?? '';
  box.rows = multiline ? 2 : 1;
  box.spellcheck = true;
  box.setAttribute('aria-label', edit.field ? label : `${label} text`);
  const shortcuts = multiline ? 'Meta+Enter Control+Enter Escape' : 'Enter Escape';
  box.setAttribute('aria-keyshortcuts', (edit.paragraph ? 'Enter Shift+Enter ' : '') + shortcuts);
  box.style.cssText = BOX;
  if (edit.sample) sampleBox(box, edit.sample, host);
  return box;
}
