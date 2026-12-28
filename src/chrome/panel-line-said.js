// What the panel's closed form has to say, said in the bar's place for words (said-place.js): a field with something
// wrong in it, words that couldn't be applied, words that were the old picture's, and what becomes of a photo. Open,
// the form says it itself, and the bar is silent, but for numbers in Layout while that is closed. Nothing is said that
// the form doesn't say, so the words live in one place each.
import { stepName } from '../model/block-said.js';
import { typeName } from '../model/block-type-name.js';
import { createChromeButton } from './button.js';
import { NO_DESCRIPTION } from './picture-words.js';
import { shortOf } from './said-fit.js';
import { putSaid, sayIn } from './said-place.js';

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
  /** The block that words were left with, which the bar then leads to. */ let left = '';
  const blocks = /** @type {{ section?: import('../model/types.js').Section,
   *   focusBlock?: (id: string) => boolean }} */ (/** @type {unknown} */ (editor));
  const go = createChromeButton(doc, 'Go to the field', () => {
    if (left) blocks.focusBlock?.(left);
    const to = field ?? panel.querySelector(`${GROUP} ui-field[invalid]`) ?? panel.querySelector(`${GROUP} ui-field`);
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
  // goes before it. Words left with another block are an answer: what the author did after that is said over it.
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
    const numbers = panel.querySelector(LAYOUT), unseen = shut || numbers?.hasAttribute('hidden') ? numbers : null;
    const from = group?.querySelector('ui-field:has([name=src])');
    // The photo's own two (block-inspector-image.js): the address has an error and a status of its own beside them.
    const wrong = wordsOf(from?.querySelector(':scope > p[role=alert]'));
    const news = wordsOf(from?.querySelector(':scope > ui-field-description[role=status]'));
    const marked = group?.querySelector('ui-field[invalid]:not([hidden])')
      // Numbers that aren't applied: Layout has a button of its own for that. A number can also be marked for what was
      // typed in the one beside it, so one the author changed goes first.
      ?? ['[invalid][data-changed]', '[data-changed]', '[invalid]']
        .map((is) => unseen?.querySelector(`ui-field${is}:not([hidden])`)).find(Boolean) ?? null;
    // A question about the old picture's words, or a picture without any.
    const asks = marked ? null : [...group?.querySelectorAll('[data-slot=agility-picture-note]:not([hidden]) p') ?? []]
      .find((node) => node.textContent);
    field = marked ?? asks?.closest('ui-field') ?? null;
    const label = field?.querySelector('ui-field-label')?.textContent?.trim() ?? '';
    // Without a field: the save an edit waited for failed, or words were left with another block.
    const [waits, errors] = ['agility-inspector-wait-note', 'agility-block-errors']
      .map((slot) => /** @type {HTMLElement | null} */ (shut ? panel.querySelector(`[data-slot=${slot}]`) : null));
    const other = wordsOf(waits) || wordsOf(errors);
    const owner = field || wordsOf(waits) || !other ? undefined
      : blocks.section?.blocks.find(({ id }) => id === errors?.dataset.left);
    left = owner?.id ?? '';
    const to = owner ? typeName(owner.type) : label;
    if (to && go.slot.textContent !== `Go to ${to}`) go.slot.textContent = `Go to ${to}`;
    if (to) go.host.setAttribute('aria-label', `Go to ${owner ? stepName(owner) : label}`);
    // Beside a save that failed there is nothing to go to first.
    go.host.hidden = !to || (left !== '' && editor.hasAttribute('draft-unsaved'));
    // A picture that never had a description only waits for one: that gives way to answers.
    grave = left ? 'answer' : asks?.textContent === NO_DESCRIPTION
      && !asks.parentElement?.querySelector('ui-button:not([disabled])') ? 'stands' : 'fault';
    const words = asks?.textContent || (label ? `${label} not saved.` : other);
    say(fault, words, shortOf(words));
    kind = wrong ? 'fault' : group?.getAttribute('data-agility-unsaved') === 'true' ? 'stands' : 'answer';
    say(photo, wrong || news, shortOf(wrong || news));
  }

  let queued = false;
  const watch = new win.MutationObserver(() => {
    if (queued) return;
    queued = true;
    win.queueMicrotask(() => { queued = false; draw(); });
  });
  watch.observe(panel, { subtree: true, childList: true, characterData: true,
    attributeFilter: ['hidden', 'invalid', 'data-agility-unsaved', 'data-changed', 'data-left'] });
  watch.observe(editor, { attributeFilter: ['draft-unsaved'] });
  return draw;
}
