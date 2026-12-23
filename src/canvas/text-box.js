// The text box on the canvas, and the line for what is wrong with it. How it opens and ends: text-edit.js.

export const SLOT = 'agility-text';
// Above the selected block's resize handles, whose 24 px press areas reach into the block (grid.js).
const BOX = 'display:block;box-sizing:border-box;width:100%;margin:0;padding:0;border:0;background:none;'
  + 'font:inherit;line-height:inherit;letter-spacing:inherit;text-align:inherit;color:inherit;resize:none;'
  + 'overflow:hidden;field-sizing:content;cursor:text;position:relative;z-index:1;--ui-ring:transparent';
const ERROR = 'display:block;margin:calc(var(--ui-spacing, 0.25rem)*1.5) 0 0;font-size:0.8125rem;font-weight:400;'
  + 'font-style:normal;line-height:1.25;letter-spacing:normal;text-align:start';
let errors = 0;
/** The words each box opened on. @type {WeakMap<Element, string>} */
const opened = new WeakMap();
const plain = (/** @type {string} */ words) => words.replace(/\s+/g, ' ').trim();

/** Whether there are words in `box` that aren't the ones it opened on. @param {HTMLTextAreaElement} box */
export const hasNewWords = (box) => Boolean(box.value.trim()) && plain(box.value) !== plain(opened.get(box) ?? '');

/** @param {Document} doc @param {import('./text-edit.js').TextEdit} edit @param {string} value what stands in it
 * @param {string} shown what the block shows where it has no words of its own */
export function textBox(doc, edit, value, shown) {
  const { multiline, label, words } = edit;
  const box = /** @type {HTMLTextAreaElement} */ (doc.createElement('textarea'));
  box.dataset.slot = SLOT;
  box.dir = 'auto';
  box.value = value;
  opened.set(box, words);
  if (!words && shown) box.placeholder = shown;
  box.rows = multiline ? 2 : 1;
  box.spellcheck = true;
  box.setAttribute('aria-label', edit.field ? label : `${label} text`);
  const shortcuts = multiline ? 'Meta+Enter Control+Enter Escape' : 'Enter Escape';
  box.setAttribute('aria-keyshortcuts', (edit.paragraph ? 'Enter Shift+Enter ' : '') + shortcuts);
  box.style.cssText = BOX;
  // Prose errors appear below the words. A button keeps its size, and the bar has them.
  const error = doc.createElement('span');
  error.dataset.slot = 'field-error';
  error.id = `${SLOT}-error-${++errors}`;
  error.dir = 'ltr';
  error.style.cssText = ERROR;
  return { box, error };
}
