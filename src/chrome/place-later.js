// What the author did last to a block's place stands. Numbers typed under Layout and not applied go when the author
// then moves or resizes the block, takes a step back that moves it, or resets the view, and the bar names them. A step
// from an app or from somebody else, and Pin frame, leave them (docs/TEXT-OWNER.md).
import { resolvePlaces } from '../canvas/grid.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { blockName } from '../model/block-name.js';
import { frameAt, isPinned } from '../model/place.js';
import { REPLACED, replacing } from './form-said.js';
import { numbersGone, numbersNotice, REFUSED } from './inspector-notice.js';
import { shortOf } from './said-fit.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('./place-inspector.js').LayoutOp} LayoutOp */
/** @param {HTMLElement} editor @param {Pick<import('./fields-said.js').Said, 'gone'>} told
 * @param {Pick<ReturnType<typeof import('./place-inspector.js').createPlaceInspector>, 'pending' | 'discard'>} place
 * @returns {(apply: () => boolean) => boolean} takes the step of Reset, which goes the same way */
export function laterMoves(editor, told, place) {
  /** Whether Reset was pressed and isn't in the page yet: an app may have to answer first. */ let resets = false;
  (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.()?.follow?.((/** @type {Section} */ before,
    /** @type {Section} */ after, /** @type {boolean} */ own) => {
    const typed = place.pending(), pressed = resets;
    resets = false;
    // A block that is deleted is named so, when the panel leaves it.
    if (!typed || !after.blocks.some(({ id }) => id === typed.block.id)) return;
    // Only in the view they were typed in: a move in another view counts when it moves the block there too.
    const pinned = (/** @type {Section} */ page) => isPinned(frameAt(page, typed.frame) ?? {});
    const area = (/** @type {Section} */ page) => String(resolvePlaces(page, typed.frame)[typed.block.id]?.area);
    const reset = pressed && pinned(before) && !pinned(after);
    if (!reset && !(own && area(before) !== area(after))) return;
    place.discard();
    told.gone(numbersGone(`The layout of “${blockName(typed.block)}” changed`, typed.numbers));
  });
  return (apply) => {
    resets = true;
    const taken = apply();
    if (!taken) resets = false;
    return taken;
  };
}

/** Numbers under Layout that somebody else changed while the author's stood there. The bar says that theirs was
 * replaced once the step is in the page, which an app may have to answer first, and only if it was: the rows the block
 * leaves empty close, so it can land where it stood. Of Pin frame and Reset it says when they were refused, at most
 * until the layout is so (fields-said.js has what else ends it). @param {HTMLElement} editor
 * @param {Pick<import('./fields-said.js').Said, 'page' | 'gone' | 'back'>} told
 * @returns {(op: LayoutOp, over: number[], apply: () => boolean, no?: () => void) => boolean}
 * takes the step. `over`: which numbers, of row, column and their spans. `no`: the app took it, and then refused it */
export function overTheirs(editor, told) {
  /** @type {{ op: LayoutOp, over: number[], page: unknown, fields: unknown, no?: () => void } | null} */
  let waits = null;
  /** Another page, or under contract 0.2 another `rev` from the host, drops a step that waits. Nobody knows then how it
   * went. */
  const here = () => {
    const { contract, rev } = /** @type {any} */ (editor);
    return `${told.page()} ${contract === '0.2' && rev}`;
  };
  /** Other `fieldRevs` from the host drop it too, under 0.2. A no leaves them as they were, but a yes brings new ones
   * before the step is in the page, so only an error asks for them. */
  const fields = () => {
    const { contract, fieldRevs } = /** @type {any} */ (editor);
    return contract === '0.2' && JSON.stringify(fieldRevs);
  };
  (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.()?.follow?.((/** @type {Section} */ before,
    /** @type {Section} */ after) => {
    const mine = waits;
    waits = null;
    if (!mine || mine.page !== here()) return;
    const { op, over } = mine;
    if (op.op !== 'place') return;
    const area = (/** @type {Section | null} */ page) => page && resolvePlaces(page, op.frame)[op.id]?.area;
    const [was, now] = [before, after].map((page) => {
      const [r0, c0, r1, c1] = area(page) ?? [];
      return [r0, c0, r1 - r0, c1 - c0];
    });
    if (!over.some((index) => was[index] !== now[index])) return;
    const read = () => ({ stored: 'now', runs: area((/** @type {any} */ (editor)).section) });
    // The editor has the step in its page right after this.
    queueMicrotask(() => replacing(editor, read, 'before', null, shortOf(REPLACED))());
  });
  const busy = () => (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.().busy?.();
  /** @param {import('../ops/place.js').PinFrameOp} op */
  const refused = ({ frame, pin }) => told.gone(() => {
    const now = frameAt((/** @type {any} */ (editor)).section, frame);
    return !now || isPinned(now) === !!pin ? '' : numbersNotice(`${frame[0].toUpperCase()}${frame.slice(1)}`,
      pin ? 'Pin frame' : 'Reset to derived layout', REFUSED);
  }, `pin ${frame}`);
  // The app said no. While it still has to answer, an error is about something else, such as a page it can't put in.
  editor.addEventListener('bp-agility:error', () => {
    if (busy()) return;
    const mine = waits;
    waits = null;
    if (mine?.page === here() && mine?.fields === fields()) mine?.no?.();
  });
  return (op, over, apply, no = () => { if (op.op === 'pin-frame') refused(op); }) => {
    const earlier = waits;
    if (op.op === 'pin-frame' && !busy()) told.back(`pin ${op.frame}`);
    waits = { op, over, page: here(), fields: fields() };
    const taken = apply();
    // Refused, as while the app still has to answer an earlier step: that one goes on waiting.
    if (!taken) waits = earlier;
    // Still there, so the app has yet to answer. A no at once to a number is the caller's to name.
    else if (waits) waits.no = no;
    if (!taken && op.op === 'pin-frame' && !busy()) no();
    return taken;
  };
}
