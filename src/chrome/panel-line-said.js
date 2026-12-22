// What the panel's closed form has to say, said in the bar's place for words (said-place.js): a field with something
// wrong in it, words that couldn't be applied, words that were the old picture's, and what becomes of a photo.
// Open, the form says it itself, and the bar is silent. Nothing is said that the form doesn't say, so the words live
// in one place each.
import { createChromeButton } from './button.js';
import { NO_DESCRIPTION } from './picture-words.js';
import { shortOf } from './said-fit.js';
import { putSaid, sayIn, settleSaid } from './said-place.js';

const GROUP = ':scope > [data-block-type]:not([hidden])', LAYOUT = ':scope > [data-slot=agility-place-disclosure]';
/** @param {Element | null | undefined} node */
const wordsOf = (node) => node && !node.hasAttribute('hidden') ? node.textContent?.trim() ?? '' : '';

/**
 * @param {{ editor: Element, panel: Element, closed: () => boolean, open: () => void }} form
 * @returns {() => void} says it again, after the form was opened or closed
 */
export function mountLineSaid({ editor, panel, closed, open }) {
  const doc = editor.ownerDocument, win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const [fault, photo] = [0, 1].map(() => {
    const made = doc.createElement('p');
    made.setAttribute('role', 'status');
    made.style.margin = '0';
    return made;
  });
  /** @type {Element | null} the field to go to */ let field = null;
  const go = createChromeButton(doc, 'Go to the field', () => {
    const to = field;
    open();
    if (to?.closest('[hidden]')) /** @type {HTMLElement | null} */ (
      panel.querySelector('[data-slot=agility-place-toggle] [data-slot=button]'))?.click();
    /** @type {HTMLElement | null | undefined} */ (to?.querySelector('input, textarea'))?.focus();
  }, true);
  go.setDisabled(false);
  /** @typedef {import('./said-place.js').Kind} Kind */
  /** @type {Kind} */ let grave = 'fault';
  /** @type {Kind} */ let kind = 'answer';
  // Nobody sees the form, so no answer covers what is wrong there, and it stands until mended. Only a save that failed
  // goes before it.
  putSaid(editor, [fault, go.host], () => grave, { fits: true });
  putSaid(editor, [photo], () => kind, { fits: true });

  /** What was said last. In little room the place writes fewer words, and the same is not said twice for that.
   * @type {Map<HTMLElement, string>} */ const told = new Map();
  /** @param {HTMLElement} node @param {string} words @param {string} [short] */
  const say = (node, words, short = '') => {
    if ((told.get(node) ?? '') === words) return;
    told.set(node, words);
    sayIn(node, words, { short });
  };

  function draw() {
    const shut = closed(), group = shut ? panel.querySelector(GROUP) : null;
    const from = group?.querySelector('ui-field:has([name=src])');
    // The photo's own two (block-inspector-image.js): the address has an error and a status of its own beside them.
    const wrong = wordsOf(from?.querySelector(':scope > p[role=alert]'));
    const news = wordsOf(from?.querySelector(':scope > ui-field-description[role=status]'));
    const marked = [group, shut ? panel.querySelector(LAYOUT) : null]
      .map((part) => part?.querySelector('ui-field[invalid]:not([hidden])')).find(Boolean);
    // A question about the old picture's words, or a picture without any.
    const asks = marked ? null : [...group?.querySelectorAll('[data-slot=agility-picture-note]:not([hidden]) p') ?? []]
      .find((node) => node.textContent);
    field = marked ?? asks?.closest('ui-field') ?? null;
    const label = field?.querySelector('ui-field-label')?.textContent?.trim() ?? '';
    // Without a field: the save an edit waited for failed, or words were left with another block.
    const other = shut ? ['agility-inspector-wait-note', 'agility-block-errors']
      .map((slot) => wordsOf(panel.querySelector(`[data-slot=${slot}]`))).find(Boolean) ?? '' : '';
    if (label && go.slot.textContent !== `Go to ${label}`) {
      go.slot.textContent = `Go to ${label}`;
      go.host.setAttribute('aria-label', `Go to ${label}`);
    }
    go.host.hidden = !label;
    // A picture that never had a description only waits for one: that gives way to answers.
    const was = grave;
    grave = asks?.textContent === NO_DESCRIPTION
      && !asks.parentElement?.querySelector('ui-button:not([disabled])') ? 'stands' : 'fault';
    const end = other.indexOf('applied.') + 8;
    const words = asks?.textContent || (label ? `${label} not saved.` : other);
    say(fault, words, words === other && end > 8 ? other.slice(0, end) : shortOf(words));
    if (grave !== was) settleSaid(fault); // the same words can weigh more, or less
    kind = wrong ? 'fault' : group?.getAttribute('data-agility-unsaved') === 'true' ? 'stands' : 'answer';
    say(photo, wrong || news, shortOf(wrong || news));
  }

  let queued = false;
  new win.MutationObserver(() => {
    if (queued) return;
    queued = true;
    win.queueMicrotask(() => { queued = false; draw(); });
  }).observe(panel, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'invalid', 'data-agility-unsaved'] });
  return draw;
}
