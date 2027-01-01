// The steps the page lends the bar's Undo and Redo, and their keys, and which of them counts. They run only while the
// editor has no step of its own there. Two say what a press takes even when it has one, since both go before it: a
// picture on its way, and then the words in an open text.

/** `here`: whether the page it is for is open, which only a picture on its way has (picture-undo.js). `open`: it is the
 * words in an open text (writing-page.js), and counts after all else that is lent, as Undo reset.
 * @typedef {{ title: string, run: () => void, here?: () => boolean, open?: boolean }} LentStep */
/** @typedef {'undo' | 'redo'} Side */
/** @type {WeakMap<Element, { lend: (side: Side, step: LentStep | null, was?: LentStep) => void,
 *   press: (side: Side, form?: boolean) => void }>} */
const lent = new WeakMap();

/** What is lent to one bar.
 * @param {Element} bar @param {() => import('./bar.js').BarState | null} now @param {() => void} sync draws the bar
 * @param {(side: Side, form?: boolean) => void} press */
export function lentSteps(bar, now, sync, press) {
  /** The newest last. That one counts, and when it is taken back the one before it.
   * @type {Record<Side, LentStep[]>} */ const steps = { undo: [], redo: [] };
  // A lent Redo also waits while the editor can undo, since a new edit ends what Redo would take again.
  const borrowed = (/** @type {Side} */ side) => {
    const last = now();
    return last && !last.readOnly && !last.canUndo && !(side === 'redo' && last.canRedo)
      ? steps[side].findLast((one) => one.here?.() ?? true) ?? null : null;
  };
  lent.set(bar, {
    lend(side, next, was) {
      const others = next || was ? steps[side].filter((one) => one !== was) : [];
      steps[side] = !next ? others : next.open ? [next, ...others] : [...others, next];
      sync();
    }, press,
  });
  return { borrowed,
    /** What Undo takes before the editor's own step, or in its place. */
    first: () => steps.undo.find((one) => one.here?.()) ?? borrowed('undo') ?? steps.undo.find((one) => one.open) };
}

/** Lends the bar's Undo (or Redo), and its keys, a step of the page's own while the editor has none, as Undo reset;
 * null takes back all that is lent there.
 * @param {Element | null | undefined} bar @param {LentStep | null} step @param {Side} [side]
 * @returns {() => void} takes back this one, and no other's */
export function lendUndo(bar, step, side = 'undo') {
  const lend = bar && lent.get(bar)?.lend;
  lend?.(side, step);
  return () => { if (step) lend?.(side, null, step); };
}

/** @param {Element} host */
export function barPress(host) {
  const bar = host.querySelector('[data-slot=agility-bar]');
  return bar && lent.get(bar)?.press;
}

/** Undo (or Redo) as the bar in `host` takes it, the lent step included; a host without a bar does it on its own.
 * @param {Element & { undo: () => unknown, redo?: () => unknown }} host @param {Side} [side] */
export function barUndo(host, side = 'undo') {
  const press = barPress(host);
  press ? press(side) : side === 'undo' ? host.undo() : host.redo?.();
}
