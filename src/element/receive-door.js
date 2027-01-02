// The way in for a change somebody else has saved (docs/SEAMS.md, seam 4): it is taken whole, now, or not at all, and
// then the app is told why and still has it. Nothing is kept here for later, and no words being written give way.
import { formIn, afterPress } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { applyMoveBlock } from '../ops/move-block.js';
import { fromCoreOp } from './core-ops.js';
import { settleFieldSteps, unknownField } from './field-step.js';
import { OWN_BOX } from './late-answer.js';
import { applyEditorOp } from './proof.js';
import { ctrlOf } from './proposal-door.js';

/** What the app does with a change that isn't taken: hands it over again in a moment, or takes the page again.
 * @type {Record<string, 'later' | 'reload'>} */
const NEXT = { saving: 'later', locked: 'later', moving: 'later', writing: 'later', 'no-page': 'reload',
  revision: 'reload', invalid: 'reload', 'stored-page': 'reload' };

/** @typedef {{ prevRev: string, rev: string, actor?: string,
 *   patch: import('./proof.js').EditorOp | import('./proof.js').EditorOp[] }} Edit */
/** @typedef {'saving' | 'locked' | 'moving' | 'writing' | 'no-page' | 'revision' | 'invalid' | 'stored-page'} Reason */
/** `rev`: the one the page has now. `message`: what was wrong with an `invalid` change.
 * @typedef {{ ok: true, rev: string } | { ok: false, reason: Reason, next: 'later' | 'reload', rev: string,
 *   message?: string }} Received */

/** Editors whose page Agility itself saves in Barkpark. Its copy there would still be the old one.
 * @type {WeakSet<object>} */
const stored = new WeakSet();
/** @param {object} editor */
export const savesItself = (editor) => { stored.add(editor); };

/** The revision an editor made itself for the author's step, when no `accept` gives one. It can be the very number that
 * somebody else's change got, so it says nothing of which page this is until the app has given `rev`.
 * @type {WeakMap<object, { rev: string, epoch: number }>} */
const made = new WeakMap();
/** Before any listener of the app's. @param {HTMLElement} el */
export const notesOwn = (el) => el.addEventListener('bp-agility:ops', () => {
  const editor = /** @type {import('./bp-agility.js').BpAgility} */ (el), { rev } = editor;
  if (editor[STANDALONE_HISTORY]().request.local()) made.set(el, { rev, epoch: ctrlOf(el).epoch });
});
/** The app gives the revision. @template T @param {object} el @param {T} rev @returns {T} */
export function given(el, rev) {
  made.delete(el);
  return rev;
}

const noop = () => {};

/** Whether a text or a form is open on a block that `ids` names, written in or not, or an app's own editor anywhere on
 * the canvas, which a drawing takes away. @param {HTMLElement} canvas @param {Set<unknown>} ids */
function writing(canvas, ids) {
  const form = formIn(canvas);
  if (canvas.parentElement?.querySelector(OWN_BOX) || (form && ids.has(form.id))) return true;
  return [...canvas.querySelectorAll('[data-slot="agility-text"]')].some((box) =>
    ids.has(/** @type {HTMLElement | null} */ (box.closest('[data-slot="agility-block"]'))?.dataset.blockId));
}

/** The ops as `bp-agility:ops` gives them under contract 0.2, in the editor's own spelling.
 * @param {import('../model/types.js').Section} section @param {any[]} ops */
function fromCore(section, ops) {
  let at = section;
  return ops.map((op) => {
    const own = fromCoreOp(op, at);
    at = (own.op === 'move-block' ? applyMoveBlock : applyEditorOp)(at, own).section;
    return own;
  });
}

/** @param {import('./bp-agility.js').BpAgility} el @param {Edit} edit @returns {Received} */
export function receiveEdit(el, edit) {
  const page = el[STANDALONE_HISTORY](), ctrl = ctrlOf(el);
  const canvas = /** @type {HTMLElement | null} */ (el.querySelector('[data-slot=agility-canvas]'));
  /** @param {Reason} reason @param {string} [message] @returns {Received} */
  const no = (reason, message) => ({ ok: false, reason, next: NEXT[reason], rev: el.rev, ...(message && { message }) });
  const section = ctrl.rawSection;
  if (!section) return no('no-page');
  if (stored.has(el)) return no('stored-page');
  // The answer can change the revision, so until it comes nobody knows whether this one fits.
  const own = made.get(el), unsaved = own?.rev === el.rev && own?.epoch === ctrl.epoch;
  const { steps } = page.request;
  if (page.busy() || steps.on || el.hasAttribute('draft-saving') || unsaved) return no('saving');
  const { prevRev, rev, actor, patch } = edit ?? {};
  if (typeof rev !== 'string' || !rev || rev === prevRev) return no('invalid', 'A change needs a new rev');
  if (el.rev !== prevRev) return no('revision');
  if (ctrl.isReadOnly()) return no('locked');
  if (ctrl.lifted() || ctrl.keyRunActive() || (canvas && afterPress(canvas, noop))) return no('moving');
  let ops;
  try {
    ops = page.copy([patch].flat());
    if (!ops.length) return no('invalid', 'A change needs at least one op');
    if (page.request.core()) ops = fromCore(section, ops);
    page.prepare(section, ops);
  } catch (error) { return no('invalid', /** @type {Error} */ (error).message); }
  const lacks = unknownField(el.fields, ops);
  if (lacks !== undefined) return no('invalid', `A block is filled from “${lacks}”, which isn’t in the page’s fields`);
  if (canvas && writing(canvas, new Set(ops.map(({ id }) => id)))) return no('writing');
  // The fence it was sent with is over. Undo sends the step by the revision the page has then.
  for (const op of ops) delete op.ifRev;
  const chosen = el.selected;
  steps.during(() => {
    page.receive({ prevRev, rev, actor: actor || 'Somebody else', patch: ops }, true);
    settleFieldSteps(el, { ops }); // a field's value lives outside the section
    // The panel beside the page keeps a list of the fields too, which is the one that is saved (binding-mount.js).
    if (el.fields) el.dispatchEvent(new Event('bp-agility:fields'));
    // What stands beside the page follows `select`, and no step of the author's is told of.
    el.select(chosen);
    if (el.selected.join() === chosen.join()) el.emit('select', { ids: el.selected });
  });
  return { ok: true, rev: el.rev };
}
