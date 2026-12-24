// For a measurement, never merged. What one round of measure-press.mjs says, read from its page's own record.

/** What became of the presses of one round. The test presses the handle, then the label, then Apply.
 * @param {any} page @param {boolean} red */
export function verdict(page, red) {
  const downs = (page?.events ?? []).filter((/** @type {any} */ each) => each.what === 'pointerdown');
  const [handle, label, apply] = downs;
  if (handle?.is !== 'handle' || !label) return 'setup';
  if (label.is !== 'label') return 'label missed';
  if (apply?.is !== 'Apply') return red ? 'Apply missed' : 'setup';
  return red ? 'red after its presses' : 'pass';
}

/** @param {any} page @param {string} what @param {number} [press] */
const find = (page, what, press) => page?.events.find((/** @type {any} */ each) =>
  each.what === what && (!press || each.press === press));
/** @param {string | undefined} box */
const topOf = (box) => Number(box?.split(',')[1] ?? NaN);
const by = (/** @type {number} */ to, /** @type {number} */ from) => Math.round((to - from) * 10) / 10;

/** What became of an author's press. @param {any} page @param {any} author */
export function scrolled(page, author) {
  const label = find(page, 'pointerdown', 2);
  if (!author || !label || author.had.where !== 'nowhere') return 'setup';
  return label.is === 'label' ? 'pass' : 'label missed';
}

/** The panel and the field in one round. `moved`: from the aim to the press, in px. A test aims when the press is asked
 * for: `waited` is how much of it came before the mouse did, and `under` how much came after.
 * @param {any} page @param {any} author */
export function movement(page, author) {
  const events = /** @type {any[]} */ (page?.events ?? []), down = find(page, 'pointerdown', 2);
  const came = events.slice(0, Math.max(0, events.indexOf(down))).findLast((each) => each.what === 'pointermove');
  const aim = topOf(author ? author.aimed.box : find(page, 'asked')?.label), top = topOf(down?.label);
  const [, , , high] = (down?.label ?? '').split(',').map(Number);
  const grown = find(page, 'grown')?.after, moved = by(top, aim);
  return { grown: grown?.grown === true, grew: grown?.by, from: grown?.y, moved,
    waited: author ? undefined : by(topOf(came?.label), aim), under: author ? undefined : by(top, topOf(came?.label)),
    // The middle of the field is what was aimed at.
    left: Math.abs(moved) > high / 2, spot: down?.spot };
}

/** The page's own words about the label press: as the mouse came, as it was pressed, and right after.
 * @param {any} page */
export function aboutLabel(page) {
  const events = /** @type {any[]} */ (page?.events ?? []);
  const down = events.findIndex((each) => each.what === 'pointerdown' && each.press === 2);
  if (down < 0) return null;
  const short = (/** @type {any} */ each) => each && { ms: each.ms, hit: each.hit, seen: each.panel?.seen,
    text: each.panel?.text, chosen: each.panel?.chosen, why: each.panel?.why };
  const up = events.slice(0, down).findLast((each) => each.what === 'pointerup');
  return { handleLetGo: up?.ms, came: short(events.slice(0, down).findLast((each) => each.what === 'pointermove')),
    pressed: short(events[down]), after: short(events.find((each) => each.what === 'after pointerdown'
      && each.press === 2)), words: events.filter((each) => each.what === 'input').at(-1) ?? null };
}
