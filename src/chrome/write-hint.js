// With no block chosen the panel is away (panel-away.js), so how to begin is said in the bar's place for words, until
// the author has changed something. A screen reader has it from the canvas itself, so it isn't read out here. It never
// covers what the bar says of the check, where that has no room beside Check page (found-words.js): "Page not checked
// yet" is said with it, and alone where both don't fit. It stands last in the place, so all else goes before it.
// A page with nothing written on it says "Title" and "Start writing" itself, and there one click is enough. And while
// a text is open the author has begun.
import { byTouch, followHands } from '../canvas/hands.js';
import { isBlankPage } from '../model/new-page.js';
import { TEXT } from './panel-away.js';
import { putSaid, sayIn } from './said-place.js';

export const BEGIN = 'Double-click the text to write.', BEGIN_TOUCH = 'Tap the text twice to write.';
const UNCHECKED = 'Page not checked yet', FOUND = '[data-slot=agility-said-line] [data-slot=agility-found]';

/** @param {Document} doc @param {Element} editor */
export function mountWriteHint(doc, editor) {
  const note = doc.createElement('p'), win = doc.defaultView;
  note.toggleAttribute('data-quiet', true);
  note.style.margin = '0';
  if (!win?.MutationObserver || !putSaid(editor, [note], 'check', { fits: true })) return;
  let said = '';
  const show = () => {
    const found = editor.querySelector(FOUND)?.textContent ?? '';
    const { section } = /** @type {any} */ (editor);
    const begins = section?.blocks.length && !isBlankPage(section) && !editor.querySelector(TEXT)
      && (!found || found === UNCHECKED);
    const how = byTouch(doc) ? BEGIN_TOUCH : BEGIN, words = !begins ? '' : found ? `${UNCHECKED}. ${how}` : how;
    if (words === said) return;
    said = words;
    sayIn(note, words, found ? { short: UNCHECKED } : {});
  };
  // The page is drawn after this, and so is what the bar says of the check. A text opens and closes.
  const watch = new win.MutationObserver(show), bar = editor.querySelector('[data-slot=agility-bar]');
  if (bar) watch.observe(bar, { subtree: true, childList: true, characterData: true });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  if (canvas) watch.observe(canvas, { subtree: true, childList: true });
  editor.addEventListener('bp-agility:select', show);
  const leave = followHands(doc, show);
  editor.addEventListener('bp-agility:ops', () => {
    leave();
    watch.disconnect();
    editor.removeEventListener('bp-agility:select', show);
    sayIn(note, '');
  }, { once: true });
  show();
}
