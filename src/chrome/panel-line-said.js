// What the panel's closed form has to say, said in the bar's place for words (said-place.js): a field with something
// wrong in it, words that couldn't be applied, a caption that was the old picture's, and what becomes of a photo.
// Open, the form says it itself, and the bar is silent. Nothing is said that the form doesn't say, so the words live
// in one place each.
import { createChromeButton } from './button.js';
import { NO_DESCRIPTION } from './picture-words.js';
import { putSaid, sayIn } from './said-place.js';

const GROUP = ':scope > [data-block-type]:not([hidden])';
/** @param {Element | null | undefined} node */
const wordsOf = (node) => node && !node.hasAttribute('hidden') ? node.textContent?.trim() ?? '' : '';

/**
 * @param {{ editor: Element, panel: Element, closed: () => boolean, open: () => void }} form
 * @returns {{ draw: () => void, answer: (words: string) => void }} `draw` says it again, after the form was opened or
 * closed; `answer` says why a button in the line does nothing
 */
export function mountLineSaid({ editor, panel, closed, open }) {
  const doc = editor.ownerDocument, win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const [fault, photo, why] = [0, 1, 2].map(() => {
    const made = doc.createElement('p');
    made.setAttribute('role', 'status');
    made.style.margin = '0';
    return made;
  });
  /** @type {HTMLElement | null} the field to go to */ let field = null;
  const go = createChromeButton(doc, 'Go to the field', () => {
    const to = field;
    open();
    /** @type {HTMLElement | null | undefined} */ (to?.querySelector('input, textarea'))?.focus();
  }, true);
  go.setDisabled(false);
  let kind = /** @type {'error' | 'answer' | 'stands'} */ ('answer');
  // It stands until it is mended: moves and "Saved." may cover it for a while, and it comes back.
  putSaid(editor, [fault, go.host], 'stands', { fits: true });
  putSaid(editor, [photo], () => kind);
  putSaid(editor, [why], 'answer', { fits: true });
  editor.addEventListener('bp-agility:select', () => sayIn(why, ''));

  /** @param {HTMLElement} node @param {string} words @param {string} [short] */
  const say = (node, words, short = '') => { if (node.textContent !== words) sayIn(node, words, { short }); };

  function draw() {
    const shut = closed(), group = shut ? panel.querySelector(GROUP) : null;
    field = /** @type {HTMLElement | null} */ (group?.querySelector('ui-field[invalid]:not([hidden])') ?? null);
    // A question about the old picture's words. The empty alt text shows in the line itself.
    const asks = field ? null : [...group?.querySelectorAll('[data-slot=agility-picture-note]:not([hidden]) p') ?? []]
      .find((node) => node.textContent && node.textContent !== NO_DESCRIPTION);
    if (asks) field = asks.closest('ui-field');
    const label = field?.querySelector('ui-field-label')?.textContent?.trim() ?? '';
    // Without a field: the save an edit waited for failed, or words were left with another block.
    const other = shut ? ['agility-inspector-wait-note', 'agility-block-errors']
      .map((slot) => wordsOf(panel.querySelector(`[data-slot=${slot}]`))).find(Boolean) ?? '' : '';
    if (label && go.slot.textContent !== `Go to ${label}`) {
      go.slot.textContent = `Go to ${label}`;
      go.host.setAttribute('aria-label', `Go to ${label}`);
    }
    go.host.hidden = !label;
    const end = other.indexOf('applied.') + 8;
    const words = asks?.textContent || (label ? `${label} not saved.` : other);
    say(fault, words, words === other && end > 8 ? other.slice(0, end) : '');

    const from = group?.querySelector('ui-field:has([name=src])');
    const wrong = wordsOf(from?.querySelector(':scope > [role=alert]'));
    const news = wordsOf(from?.querySelector(':scope > [role=status]'));
    kind = wrong ? 'error' : group?.getAttribute('data-agility-unsaved') === 'true' ? 'stands' : 'answer';
    say(photo, wrong || news);
  }

  let queued = false;
  new win.MutationObserver(() => {
    if (queued) return;
    queued = true;
    win.queueMicrotask(() => { queued = false; draw(); });
  }).observe(panel, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'invalid', 'data-agility-unsaved'] });
  return { draw, answer: (words) => sayIn(why, words) };
}
