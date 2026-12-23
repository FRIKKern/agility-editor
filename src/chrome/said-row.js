// The button for text to fetch, beside the bar's place for words (said-place.js), whatever else is said there. On a
// wide page it is at the far right. In little room it has a row of its own under the words, or shares the one that
// Retry save stands on, always at the end of it. So the page moves when it comes and when it goes, and not in between.

/** The bar's width in letters (rem) from which words and button stand side by side. */
const WIDE = 40;
/** @type {WeakMap<HTMLElement, HTMLElement>} */
const rows = new WeakMap();

const placeOf = (/** @type {Element | null} */ editor) => /** @type {HTMLElement | null} */ (
  editor?.querySelector?.('[data-slot="agility-said"]') ?? null);

/** @param {Element | null} editor @param {HTMLElement | null} button null takes it away */
export function putRow(editor, button) {
  const hold = placeOf(editor), was = hold && rows.get(hold);
  if (!hold || was === (button ?? undefined)) return;
  was?.remove();
  if (button) {
    rows.set(hold, button);
    hold.append(button);
    return layRow(hold);
  }
  rows.delete(hold);
  Object.assign(hold.style, { display: '', flexWrap: '', alignItems: '', gap: '' });
  Object.assign(/** @type {HTMLElement} */ (hold.firstElementChild).style, { flex: '', minWidth: '', minHeight: '' });
}

/** Lays the words and the button out in the room there is. @param {HTMLElement} hold */
export function layRow(hold) {
  const button = rows.get(hold);
  if (!button) return;
  const line = /** @type {HTMLElement} */ (hold.firstElementChild);
  const win = hold.ownerDocument.defaultView, bar = /** @type {HTMLElement} */ (hold.parentElement);
  const rem = parseFloat(win?.getComputedStyle(hold.ownerDocument.documentElement).fontSize ?? '') || 16;
  const wide = bar.clientWidth >= WIDE * rem, gap = rem / 4;
  Object.assign(hold.style, { display: 'flex', flexWrap: wide ? 'nowrap' : 'wrap', alignItems: 'center',
    gap: wide ? '0 0.75rem' : '0.25rem' });
  // The words keep the height they have alone, so they don't move what is under them as they change.
  Object.assign(line.style, { flex: wide ? '1 1 0' : '1 0 100%', minWidth: '0', minHeight: hold.style.minHeight });
  Object.assign(button.style, { flex: 'none', alignSelf: 'center', marginInlineStart: 'auto', marginBlockStart: '0' });
  if (wide) return;
  // Retry save, and what else is pressed there: beside the last of them there may be room.
  const last = /** @type {HTMLElement[]} */ ([...line.querySelectorAll('[data-slot="button"]')])
    .findLast((node) => node.offsetHeight);
  if (!last) return;
  const at = last.getBoundingClientRect(), all = line.getBoundingClientRect(), own = button.getBoundingClientRect();
  if (Math.abs(at.bottom - all.bottom) > 2 || all.right - at.right < own.width + 2 * gap) return;
  // Pulled up by more than its own height it leaves a row of no height, and centred in that it would stand half of the
  // rest too low: 2 px.
  Object.assign(button.style, { alignSelf: 'flex-start', marginBlockStart: `${at.top - all.bottom - gap}px` });
}
