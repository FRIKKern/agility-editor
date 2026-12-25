import { shortLabel, withoutStop } from '../model/short-label.js';
import { createChromeButton } from './button.js';
import { topRoom } from './calm-bar.js';

/** The longest block name a Show button reads out as it is, in graphemes; a longer one is cut short at a word. */
export const SHOW_NAME_MAX = 24;

/** A block's name cut short as its Show button cuts it, also for a row that lists several. @param {string} name */
export const shortShowName = (name) => shortLabel(name.replace(/\s+/g, ' ').trim(), SHOW_NAME_MAX);

/**
 * What a Differences row's Show button says, one rule for Email and Terminal: the name its row shows, so the button
 * and the row name one block alike. A short name reads as it is, "Show Figure"; a longer one, a block's own words, is
 * cut short at a word, "Show The Old Library, side…", by the rule every short label follows (short-label.js). The
 * accessible name holds the whole name, and starts with the visible label up to its cut.
 * @param {string} name the block's name as its row shows it @returns {{ label: string, name: string }}
 */
export function showLabels(name) {
  // A name that ends a sentence drops its full stop before "on the Web canvas".
  const whole = withoutStop(name.replace(/\s+/g, ' ').trim());
  return { label: `Show ${shortShowName(name)}`, name: `Show ${whole} on the Web canvas` };
}

/** @param {string[]} names "A, B and C" */
const listed = (names) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';

/**
 * A page-wide difference naming the groups of blocks it is about (Terminal's stacking note), each block quoted (a
 * name may hold a comma) and cut short as its Show button cuts it; a block with no name is left out.
 * @param {string} message @param {readonly (readonly string[])[]} groups @param {ReadonlyMap<string, string>} names
 */
export function stackNote(message, groups, names) {
  const quoted = (/** @type {string} */ id) => names.has(id) ? [`“${shortShowName(names.get(id) ?? '')}”`] : [];
  const lists = groups.map((ids) => listed(ids.flatMap(quoted))).filter(Boolean);
  return lists.length ? `${message} ${lists.join('; ')}.` : message;
}

/** @param {Document} doc @param {string} blockName @param {() => void} show */
export function createShowButton(doc, blockName, show) {
  const { label, name } = showLabels(blockName);
  const button = createChromeButton(doc, name, show);
  button.slot.textContent = label;
  button.slot.setAttribute('aria-label', name);
  button.slot.title = name;
  button.slot.style.cssText = 'box-sizing: border-box; max-width: 100%; height: auto;'
    + ' min-height: var(--bark-button-height); padding-block: var(--ui-spacing, 0.25rem); white-space: normal;'
    + ' overflow-wrap: anywhere; text-align: start;';
  return button;
}

/**
 * Back to Proof: focus goes back to the Show that left, else (gone or hidden) to the Proof result, which stays
 * focusable while it reads Not checked yet. The ring shows after a click too, so the eye lands where focus did.
 * @param {HTMLElement} slot the Show button's own button
 */
export function backToProof(slot) {
  const doc = slot.ownerDocument;
  for (const target of [slot, doc.getElementById('proof-status')]) {
    target?.focus(/** @type {FocusOptions} */ ({ focusVisible: true }));
    if (!target || doc.activeElement !== target) continue;
    // Native focus may leave a partly visible button clipped when the return row disappears.
    const { top, bottom } = target.getBoundingClientRect(), from = topRoom(/** @type {Window} */ (doc.defaultView));
    if (top < from + 4 || bottom > (doc.defaultView?.innerHeight ?? 0) - 4) {
      target.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    return;
  }
}
