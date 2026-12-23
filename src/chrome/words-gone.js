// Words in the panel's fields that aren't in the page, when something else takes their place (docs/TEXT-OWNER.md, "Undo
// and Redo"). Undo and Redo never go past words that can't be applied: the page says why instead. Words of a block that
// they change, or that is deleted, go, and the page says which.
import { holdFields } from '../canvas/open-form.js';
import { sayForm } from './form-said.js';
import { goneNotice, waitsNotice } from './inspector-notice.js';
import { shortOf } from './said-fit.js';

/** Before the panel follows the editor, so that no words that go come back in its fields first.
 * @param {import('./standalone-shell.js').ShellEditor} editor @param {Element} panel
 * @param {Pick<ReturnType<typeof import('./block-inspector.js').createBlockInspector>, 'finish' | 'letGo'>} fields */
export function wordsGone(editor, panel, { finish, letGo }) {
  const page = () => (editor.section?.blocks ?? []).map((block) => ({ id: block.id, all: JSON.stringify(block) }));
  /** What is said goes when the author goes on. */ let told = false;
  const tell = (/** @type {string[]} */ ...lines) => {
    if (told || lines.length) sayForm(editor, lines.join(' '), lines.map(shortOf).join(' '));
    told = !!lines.length;
  };
  /** The step that is being taken, and the page before it.
   * @type {{ side: 'undo' | 'redo', was: ReturnType<typeof page> } | null} */ let step = null;
  holdFields(editor, (side, take) => {
    const left = finish();
    if (left) tell(waitsNotice(side, left));
    if (left) return false;
    step = { side, was: page() };
    try { return take(); } finally { step = null; }
  });
  function look() {
    tell();
    /** @type {ReturnType<typeof page> | undefined} */ let now;
    const side = step?.side, was = step?.was, gone = letGo((id) => {
      now ??= page();
      const block = now.find((each) => each.id === id);
      return !block || !!was && !was.some(({ all }) => all === block.all);
    });
    // After the page has said what was undone or deleted, which else would stand over it.
    if (gone.length) queueMicrotask(() => tell(...gone.map((written) => goneNotice(side, written))));
  }
  for (const type of ['bp-agility:select', 'bp-agility:ops']) editor.addEventListener(type, look);
  panel.addEventListener('input', () => tell());
}
