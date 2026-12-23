// Undo and Redo beside words in the panel's fields (docs/TEXT-OWNER.md, "Undo and Redo"). They never go past words
// that can't be applied: the page says why instead. Words that were kept for a block they change go, and the page says
// which.
import { holdFields } from '../canvas/open-form.js';
import { sayForm } from './form-said.js';
import { goneNotice, waitsNotice } from './inspector-notice.js';
import { shortOf } from './said-fit.js';

/** @typedef {import('../model/types.js').Block} Block */
const asWords = (/** @type {readonly Block[]} */ blocks) => blocks.map((block) => JSON.stringify(block));

/** Before the panel follows the editor: what is said goes when the author goes on.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {Element} panel
 * @param {Pick<ReturnType<typeof import('./block-inspector.js').createBlockInspector>, 'finish' | 'letGo'>} fields */
export function undoPast(editor, panel, { finish, letGo }) {
  let told = false;
  const tell = (/** @type {string[]} */ ...lines) => {
    if (told || lines.length) sayForm(editor, lines.join(' '), lines.map(shortOf).join(' '));
    told = !!lines.length;
  };
  /** The step that is being taken, and the page before it. @type {{ side: 'undo' | 'redo', was: string[] } | null} */
  let step = null;
  holdFields(editor, (side, take) => {
    const left = finish();
    if (left) tell(waitsNotice(side, left));
    if (left) return false;
    step = { side, was: asWords(editor.section?.blocks ?? []) };
    try { return take(); } finally { step = null; }
  });
  for (const type of ['bp-agility:select', 'bp-agility:ops']) editor.addEventListener(type, () => tell());
  panel.addEventListener('input', () => tell());
  return {
    /** Lets go of what was kept for the blocks the step changed. @param {readonly Block[]} blocks the page now */
    look(blocks) {
      if (!step) return;
      const { side, was } = step, now = asWords(blocks);
      const gone = letGo((id) => !now.some((block, i) => blocks[i].id === id && was.includes(block)));
      // After the page has said what was undone, which else would stand over it.
      if (gone.length) queueMicrotask(() => tell(...gone.map((written) => goneNotice(side, written))));
    },
  };
}
