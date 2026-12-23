// Words in the panel's fields that aren't in the page, when something else takes their place (docs/TEXT-OWNER.md, "Undo
// and Redo"). Undo and Redo never go past words that can't be applied: the page says why instead. Words of a block that
// they change, or that is deleted, are named, and come back when Undo or Redo makes the block again what it was.
import { holdFields } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { fieldsSaid } from './fields-said.js';
import { goneNotice } from './inspector-notice.js';
import { locked } from './save-lock.js';

/** @typedef {ReturnType<typeof import('./block-inspector.js').createBlockInspector>} Inspector */
/** Before the panel follows the editor, so that it shows the words, or doesn't, with the block.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {Element} panel
 * @param {Pick<Inspector, 'finish' | 'letGo' | 'giveBack'>} fields */
export function wordsGone(editor, panel, { finish, letGo, giveBack }) {
  const said = fieldsSaid(editor);
  const page = () => new Map((editor.section?.blocks ?? []).map((block) => [block.id, JSON.stringify(block)]));
  /** Which page is open: another number once it is replaced. */
  const era = () => (/** @type {any} */ (editor))[STANDALONE_HISTORY]?.().epoch;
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
  function look() {
    /** @type {ReturnType<typeof page> | undefined} */ let read;
    const now = () => read ??= page(), was = step?.was;
    const lost = letGo((id) => !now().has(id) || !!was && was.get(id) !== now().get(id));
    for (const kept of lost) eras.set(kept, era());
    const back = step ? giveBack((kept) => eras.get(kept) === era()
      && now().get(kept.block.id) === JSON.stringify(kept.block)) : [];
    for (const kept of back) said.back(kept);
    for (const kept of lost.filter((each) => !back.includes(each))) {
      said.gone(goneNotice(step?.side, kept.left.name, kept.written), kept);
    }
    // The step tells of itself more than once. What it changed is seen to now.
    if (step) step.was = now();
  }
  for (const type of ['bp-agility:select', 'bp-agility:ops']) editor.addEventListener(type, look);
  said.follow(panel);
}
