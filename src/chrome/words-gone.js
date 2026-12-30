// Words in the panel's fields that aren't in the page, when something else takes their place (docs/TEXT-OWNER.md, "Undo
// and Redo"). Undo and Redo never go past words that can't be applied: the page says why instead. Words of a block that
// they change, or that is deleted, are named, and come back when Undo or Redo makes the block again what it was. When
// the block is changed in another way its words stay in the fields, and are named only if they can't stand there.
import { formOf, holdFields } from '../canvas/open-form.js';
import { blockEditLabel, fieldSource, replacesUnseen } from '../core/block-content.js';
import { blockName } from '../model/block-name.js';
import { fits } from './block-inspector-kept.js';
import { inputWords } from './block-inspector-one.js';
import { fieldsSaid } from './fields-said.js';
import { overForm, REPLACED, replacing } from './form-said.js';
import { goneNotice } from './inspector-notice.js';
import { holdTyped } from './lost-words.js';
import { shortOf } from './said-fit.js';
import { LOCKED, locked } from './save-lock.js';
import { theirsLost } from './theirs-lost.js';

/** @typedef {ReturnType<typeof import('./block-inspector.js').createBlockInspector>} Inspector */
/** Before the panel follows the editor, so that it shows the words, or doesn't, with the block.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {Element} panel
 * @param {Pick<Inspector, 'finish' | 'letGo' | 'giveBack' | 'forget' | 'typed'>} fields
 * @returns {() => void} looks again, for a step the editor doesn't tell of, as somebody else's */
export function wordsGone(editor, panel, { finish, letGo, giveBack, forget, typed }) {
  holdTyped(editor, 'fields', typed);
  const said = fieldsSaid(editor);
  const page = () => new Map((editor.section?.blocks ?? []).map((block) => [block.id, block]));
  let era = said.page(), contract = editor.contract;
  /** What is changing in this turn, and the words of the page that went.
   * @type {{ contract: boolean, lost: ReturnType<typeof letGo> } | null} */ let turn = null;
  /** @type {WeakMap<object, unknown>} */ const eras = new WeakMap();
  /** The step that is being taken, and the page before it.
   * @type {{ side: 'undo' | 'redo', was: ReturnType<typeof page> } | null} */ let step = null;
  holdFields(editor, (side, take) => {
    // On a page that the host has locked nothing is undone, and the editor says so itself. A save locks nothing.
    const left = locked(editor) ? null : finish();
    if (left) said.waits(side, left);
    if (left) return false;
    step = { side, was: page() };
    try { return take(); } finally { step = null; }
  });
  /** Load and Reset have asked first. An app that puts in a page and changes the contract, in any order, hasn't.
   * The new page empties the bar, so the words are named after it. */
  function turning() {
    if (!turn) queueMicrotask(() => {
      look();
      const done = turn;
      turn = null;
      if (done?.contract) for (const kept of done.lost) said.gone(goneNotice('page', '', kept.written), kept);
    });
    return turn ??= { contract: false, lost: [] };
  }
  function look() {
    const open = said.page();
    if (contract !== editor.contract) {
      contract = editor.contract;
      turning().contract = true;
      // The contract alone counts as one new page, but the blocks are the same, so their words stay.
      if (open === era + 1) era = open;
    }
    if (era !== open) {
      era = open;
      turning().lost.push(...letGo(() => true));
      return forget();
    }
    /** @type {ReturnType<typeof page> | undefined} */ let read;
    const now = () => read ??= page(), was = step?.was;
    const text = (/** @type {unknown} */ block) => JSON.stringify(block);
    const lost = letGo((id, kept) => {
      const block = now().get(id), last = text(block);
      if (!block || !fits(kept, block, editor.values) || (was && text(was.get(id)) !== last)) return true;
      kept.seen = last;
      return false;
    });
    for (const kept of lost) eras.set(kept, said.page());
    const back = step ? giveBack((kept) => {
      const block = now().get(kept.block.id);
      return !!block && eras.get(kept) === said.page() && fits(kept, block, editor.values)
        && [kept.seen, text(kept.block)].includes(text(block));
    }) : [];
    // Named once: by the panel, which knows when they are back. This may be the first look since they were refused.
    for (const kept of [...lost, ...back]) said.back(refusedAs(kept.block.id, kept.values.get('text')));
    for (const kept of back) said.back(kept);
    for (const kept of lost.filter((each) => !back.includes(each))) {
      const side = step?.side ?? (now().has(kept.block.id) ? 'change' : undefined);
      said.gone(goneNotice(side, kept.left.name, kept.written), kept);
    }
    // The step tells of itself more than once. What it changed is seen to now.
    if (step) step.was = now();
  }
  for (const type of ['bp-agility:select', 'bp-agility:ops']) editor.addEventListener(type, look);
  said.follow(panel);
  // Which of the two was changed last, when "Edit paragraph" is open on the same block.
  panel.addEventListener('input', ({ target }) => {
    const [id, other] = editor.selected, box = /** @type {HTMLInputElement} */ (target);
    const form = !other && box.name === 'text' && formOf(canvasOf(editor), id);
    if (!form) return;
    const words = (/** @type {string} */ value) => inputWords('text', value);
    // Compared as the field does it: a space first or last is no change.
    const waits = (value = box.value) => words(value) !== words(fieldSource(page().get(id), 'text'));
    // Of another block's field the panel keeps what isn't in the page. As its step is told of, that is in the page.
    form.waits = () => editor.selected.join() === id ? waits()
      : typed().some((each) => each.id === id && waits(String(each.words)));
    form.older = () => {
      if (locked(editor)) return LOCKED;
      // The panel gives back the words it keeps for this block.
      if (editor.selected.join() !== id) editor.select([id]);
      const was = form.passed;
      form.passed = '';
      const left = finish();
      // If the field's words can't be sent, or are on their way, the form's older ones wait too.
      if (form.holds() && waits()) form.passed ||= left?.reason ?? was;
      return form.passed;
    };
  }, true);
  return look;
}

const canvasOf = (/** @type {HTMLElement} */ editor) => editor.querySelector('[data-slot=agility-canvas]');

/** What the bar knows a field's refused words by. @param {string} id of the block @param {string} [words] */
const refusedAs = (id, words = '') => `refused ${id}: ${inputWords('text', words)}`;

/** @template T @param {import('../canvas/open-form.js').Form | undefined} form @param {() => T} run @returns {T} */
const asField = (form, run) => form?.field ? form.field(run) : run();

/** The words in the panel's field were changed after those in "Edit paragraph" for the same block. The form's go in
 * first, as a step of their own, so one Undo brings them back until Cancel is pressed there, and these after them, in
 * one place: plain, without what the form formatted. The bar says that they replaced the others, and which marks went.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {import('./block-inspector.js').Patch} patch
 * @returns {boolean | undefined} undefined when no such words went in: the patch goes in as ever */
function afterForm(editor, { id, set: { text, content, ...old } }) {
  const form = typeof text === 'string' ? formOf(canvasOf(editor), id) : undefined;
  if (!form?.older) return undefined;
  const now = () => /** @type {any} */ (editor.section?.blocks.find((block) => block.id === id));
  const was = JSON.stringify(now()), name = blockName(now());
  const at = /** @type {any} */ (editor.ownerDocument.activeElement), caret = [at?.selectionStart, at?.selectionEnd];
  form.first();
  if (JSON.stringify(now()) === was) return undefined;
  // Undo doesn't bring the form's words once Cancel has dropped them, so it isn't said any more.
  const runs = () => form.made?.() === false ? null : now()?.text ?? now()?.content;
  const told = replacing(editor, () => ({ stored: JSON.stringify(now()), runs: runs() }), '', text,
    overForm(now()?.content));
  const set = { text }, more = Object.keys(old).length ? [{ op: 'patch-block', id, set: { text, ...old } }] : [];
  const done = asField(form, () => editor.apply(/** @type {any} */ ([{ op: 'paragraph-content', id, set }, ...more]),
    blockEditLabel(now(), set)));
  if (done) told();
  // The field shows the form's words by then.
  else fieldsSaid(editor).gone(goneNotice('change', name, [/** @type {string} */ (text)]),
    refusedAs(id, /** @type {string} */ (text)));
  if (done && at?.name === 'text' && !at.readOnly) at.setSelectionRange(caret[0], caret[1]);
  return done;
}

/** Puts what stands in the fields in the page. Did that replace words the page didn't show, the bar says so.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {import('./block-inspector.js').Patch} patch
 * @returns {boolean} */
export function applyPatch(editor, patch) {
  const over = afterForm(editor, patch);
  if (over !== undefined) return over;
  const block = editor.section?.blocks.find(({ id }) => id === patch.id);
  const canvas = /** @type {any} */ (replacesUnseen(block, patch.set)
    && editor.querySelector('[data-slot=agility-canvas]'));
  const form = typeof patch.set.text === 'string' ? formOf(canvasOf(editor), patch.id) : undefined;
  const edit = () => asField(form, () => editor.apply(patch, block && blockEditLabel(block, patch.set)));
  return canvas?.sayReplaced ? canvas.sayReplaced(edit) : edit();
}

/** Looks, before words in the fields go in the page, whether they take the place of another change to the block, so
 * that the bar can say so, as for "Edit paragraph" (form-said.js). theirs-lost.js decides whether any of that change is
 * gone.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {import('./block-inspector.js').Patch} patch
 * @param {Record<string, unknown>} on each part of the block without the other change @returns {() => void} */
export function fieldsOver(editor, { id, set }, on) {
  const now = () => /** @type {any} */ (editor.section?.blocks.find((block) => block.id === id)), was = now();
  const changed = Object.keys(set).filter((part) => theirsLost(part, on[part], was?.[part], set[part]));
  const pick = (/** @type {any} */ from) => changed.map((part) => from?.[part]);
  const read = () => ({ stored: JSON.stringify(pick(now())), runs: pick(now()) });
  return replacing(editor, read, JSON.stringify(pick(on)), pick(set), shortOf(REPLACED));
}
