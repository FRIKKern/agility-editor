import { startsAs, starterWords } from '../core/starter-words.js';
import { inClosedLine } from './block-inspector-one.js';
import { topRoom } from './calm-bar.js';

export { followChoice } from './block-inspector-press.js';
export { holdNumbers } from './layout-closes.js';
export { laterMoves, overTheirs } from './place-later.js';
export { publishNumbers } from './place-publish.js';
export { applyPatch, fieldsOver, wordsGone } from './words-gone.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
/** @typedef {CustomEvent<{ id: string, label: string }>} EditRequest */

const FIELD = 'input:not([type=hidden]), textarea, ui-checkbox';
const LOCKED = ':disabled, [disabled], [readonly], [read-only], [aria-disabled=true]';
/** The last three can be in the panel's line. */
const BUTTONS = '[data-slot=agility-block-actions], [data-slot=agility-place-tools],'
  + ' [data-slot=agility-place-toggle], [aria-label="Delete block"],'
  + ' ui-button[aria-label=Details]';
let nextContext = 0;

/** Whether Escape leaves the numbers in Layout alone: from Details, and in the line where the form is closed over them
 * (panel-line.js), as the author doesn't see what would go.
 * @param {Element} target */
export const keepsWords = (target) => Boolean(target.closest('ui-button[aria-label=Details]')) || inClosedLine(target);

/** @param {ShellEditor} editor @param {HTMLElement} panel
 * @param {(field: Element) => boolean} putIn puts what is typed in the page, and answers whether Escape may go on */
export function wireInspectorKeyboard(editor, panel, putIn) {
  const doc = panel.ownerDocument;
  const context = doc.createElement('span');
  context.hidden = true;
  context.id = `agility-inspector-context-${++nextContext}`;
  const status = doc.createElement('p');
  status.dataset.slot = 'agility-inspector-edit-status';
  status.style.color = 'var(--ui-foreground)';
  status.setAttribute('role', 'alert');
  panel.querySelector('h2')?.after(context, status);

  const clearStatus = () => status.replaceChildren();
  editor.addEventListener('bp-agility:select', clearStatus);
  editor.addEventListener('bp-agility:ops', clearStatus);
  editor.addEventListener('bp-agility:edit-block', (/** @type {EditRequest} */ event) => {
    const [id, other] = editor.selected;
    if (!id || other || id !== event.detail?.id || event.defaultPrevented) return;
    event.preventDefault();

    const group = panel.querySelector('[data-block-type]:not([hidden])');
    const fields = /** @type {HTMLElement[]} */ ([...group?.querySelectorAll(FIELD) ?? []])
      .filter((field) => !field.closest('[hidden]'));
    // A field still holding its template's words opens first, with them selected, so typing replaces them.
    const block = editor.section?.blocks.find((block) => block.id === id);
    const starters = starterWords(block, undefined, editor.fields);
    const open = fields.filter((field) => !field.matches(LOCKED));
    const starter = /** @type {HTMLInputElement[]} */ (open).find((field) => 'select' in field
      && starters.has(String(field.value).trim())
      // A form's title can be the author's own and still say what its intro starts as, so each answers for itself.
      && (block?.type !== 'form' || startsAs('form', field.name.replace('form-', ''), field.value)));
    const target = starter ?? open[0];
    if (!target) {
      const note = group?.querySelector('ui-field:not([hidden]) ui-field-description:not([hidden])');
      status.replaceChildren(note?.textContent || 'This block has no editable content in the inspector.');
      return;
    }
    status.replaceChildren();
    context.textContent = event.detail.label;
    const descriptions = () => (target.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    target.setAttribute('aria-describedby', [...descriptions(), context.id].join(' '));
    target.addEventListener('blur', () => {
      const remaining = descriptions().filter((id) => id !== context.id).join(' ');
      if (remaining) target.setAttribute('aria-describedby', remaining);
      else target.removeAttribute('aria-describedby');
    }, { once: true });
    target.focus();
    starter?.select();
  });

  // Let fields handle Escape first. The words go in before the focus moves, so leaving the field finds nothing new.
  // Escape on Apply, Delete block or Apply layout, where Tab from a last field stops, goes back to the block too.
  panel.addEventListener('keydown', (event) => {
    const target = /** @type {Element} */ (event.target);
    if (event.defaultPrevented || event.key !== 'Escape' || event.isComposing || event.keyCode === 229
      || !target.closest(`${FIELD}, ${BUTTONS}, [data-slot=agility-place-disclosure]`)) return;
    const [id, other] = editor.selected;
    if (!id || other || !putIn(target)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!editor.focusBlock(id)) return;
    const block = doc.activeElement;
    if (block?.getAttribute('data-block-id') === id && block.getBoundingClientRect().top < topRoom(doc.defaultView)) {
      block.scrollIntoView?.({ block: 'center' });
    }
  });
}
