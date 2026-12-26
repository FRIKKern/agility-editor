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
/** @typedef {{ block: import('../model/types.js').Block, frame: string, numbers: string }} Typed */
/** @param {HTMLElement} editor @param {Pick<import('./fields-said.js').Said, 'gone'>} told
 * @param {Pick<ReturnType<typeof import('./place-inspector.js').createPlaceInspector>, 'pending' | 'discard'>} place
 * @param {() => boolean} [resets] whether the step is the author's own Reset. Called before `overTheirs` follows it */
export function laterMoves(editor, told, place, resets = () => false) {
  (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.()?.follow?.((/** @type {Section} */ before,
    /** @type {Section} */ after, /** @type {boolean} */ own) => {
    const typed = place.pending();
    // A block that is deleted is named so, when the panel leaves it.
    if (!typed || !after.blocks.some(({ id }) => id === typed.block.id)) return;
    // Only in the view they were typed in: a move in another view counts when it moves the block there too.
    const pinned = (/** @type {Section} */ page) => isPinned(frameAt(page, typed.frame) ?? {});
    const area = (/** @type {Section} */ page) => String(resolvePlaces(page, typed.frame)[typed.block.id]?.area);
    const reset = resets() && pinned(before) && !pinned(after);
    if (!reset && !(own && area(before) !== area(after))) return;
    place.discard();
    told.gone(numbersGone(`The layout of “${blockName(typed.block)}” changed`, typed.numbers));
  });
}

/** Numbers under Layout that somebody else changed while the author's stood there. The bar says that theirs was
 * replaced once the step is in the page, which an app may have to answer first, and only if it was: the rows the block
 * leaves empty close, so it can land where it stood. Of Pin frame and Reset it says when they were refused, at most
 * until the layout is so (fields-said.js has what else ends it). @param {HTMLElement} editor
 * @param {Pick<import('./fields-said.js').Said, 'page' | 'gone' | 'back'>} told
 * `put` takes the step. `over`: which numbers, of row, column and their spans. `typed`: what `no` names if the app took
 * it, and then refused it. `resets`: whether the step that waits is Reset */
export function overTheirs(editor, told) {
  /** @type {{ op: LayoutOp, over: number[], page: unknown, fields: unknown, typed?: Typed | null,
   * no?: () => void } | null} */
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
    const { op, over, typed } = mine;
    if (op.op !== 'place') return;
    const area = (/** @type {Section | null} */ page) => page && resolvePlaces(page, op.frame)[op.id]?.area;
    const [was, now] = [before, after].map((page) => {
      const [r0, c0, r1, c1] = area(page) ?? [];
      return [r0, c0, r1 - r0, c1 - c0];
    });
    // Its row may have closed up. The rest tells it from a step that came after a drop nobody noticed.
    const [r0, c0, r1, c1] = op.area ?? [];
    if (typed && String(now.slice(1)) === String([c0, r1 - r0, c1 - c0])) said(typed);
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
  /** The refused numbers of a block in a view: those that aren't in the page yet, and all that were refused together.
   * @type {Set<[string, Set<string>, string]>} */
  const nos = new Set();
  const whose = (/** @type {Typed} */ { block, frame }) => `${frame} ${block.id}`;
  const no = (/** @type {Typed} */ typed) => {
    said(typed);
    const { block, frame, numbers } = typed, left = new Set(numbers.split(', '));
    /** @type {[string, Set<string>, string]} */ const each = [whose(typed), left, numbers];
    nos.add(each);
    told.gone(() => {
      const { section } = /** @type {any} */ (editor);
      const [r0, c0, r1, c1] = (section && resolvePlaces(section, frame)[block.id]?.area) ?? [];
      const there = [`Row ${r0}`, `Column ${c0}`, `Row span ${r1 - r0}`, `Column span ${c1 - c0}`];
      const names = [...left].filter((number) => !there.includes(number)).join(', ');
      return names && numbersNotice(blockName(block), names, REFUSED);
    }, each);
  };
  /** What was said of these numbers is over. `same`: only where just these were refused together. Beside others they
   * are named until they go in, as the host can drop the step without an answer. */
  const said = (/** @type {Typed} */ typed, same = false) => nos.forEach((each) => {
    if (each[0] !== whose(typed) || (same && each[2] !== typed.numbers)) return;
    for (const number of typed.numbers.split(', ')) each[1].delete(number);
    if (!each[1].size && nos.delete(each)) told.back(each);
  });
  // The app said no. While it still has to answer, an error is about something else, such as a page it can't put in.
  editor.addEventListener('bp-agility:error', () => {
    if (busy()) return;
    const mine = waits;
    waits = null;
    if (mine?.page === here() && mine?.fields === fields()) mine?.no?.();
  });
  /** @type {(op: LayoutOp, over: number[], apply: () => boolean, typed?: Typed | null) => boolean} */
  const put = (op, over, apply, typed) => {
    const earlier = waits;
    if (op.op === 'pin-frame' && !busy()) told.back(`pin ${op.frame}`);
    if (typed) said(typed, true);
    waits = { op, over, page: here(), fields: fields(), typed };
    const taken = apply();
    // Refused, as while the app still has to answer an earlier step: that one goes on waiting, unless it was dropped.
    if (!taken) waits = busy() && earlier?.fields === fields() ? earlier : null;
    // Still there, so the app has yet to answer. A no at once to a number is the caller's to name.
    else if (waits) waits.no = () => { if (op.op === 'pin-frame') refused(op); else if (typed) no(typed); };
    if (!taken && op.op === 'pin-frame' && !busy()) refused(op);
    return taken;
  };
  return { put, no, resets: () => waits?.op.op === 'pin-frame' && !waits.op.pin && waits.page === here() };
}
