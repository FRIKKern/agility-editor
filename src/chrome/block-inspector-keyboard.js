import { starterWords } from '../core/starter-words.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
/** @typedef {CustomEvent<{ id: string, label: string }>} EditRequest */

const FIELD = 'input:not([type=hidden]), textarea, ui-checkbox';
const LOCKED = ':disabled, [disabled], [readonly], [read-only], [aria-disabled=true]';
/** The last three can be in the panel's line. */
const BUTTONS = '[data-slot=agility-block-actions], [data-slot=agility-place-toggle], [aria-label="Delete block"],'
  + ' ui-button[aria-label=Details]';
/** What isn't on the page yet: something wrong, numbers for Layout, or words that wait for a save. */
const WAITING = '[data-form][invalid], [data-form] [invalid], [aria-label="Apply layout"]:not([disabled]),'
  + ' [data-slot=agility-inspector-wait-note]:not([hidden])';
let nextContext = 0;

/** Whether Escape leaves the words typed in the panel alone: from Details, and where the form is closed over them
 * (panel-line.js), from a button, or from the line's field while the form holds something that waits.
 * @param {Element} panel @param {Element} target */
export const keepsWords = (panel, target) => Boolean(target.closest('ui-button[aria-label=Details]')
  || (panel.closest('[data-line]:not([data-open])') && (!target.closest('ui-field')
    || panel.querySelector(WAITING))));

/** @param {ShellEditor} editor @param {HTMLElement} panel @param {() => boolean} discard */
export function wireInspectorKeyboard(editor, panel, discard) {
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
    const starters = starterWords(editor.section?.blocks.find((block) => block.id === id), undefined, editor.fields);
    const open = fields.filter((field) => !field.matches(LOCKED));
    const starter = /** @type {HTMLInputElement | undefined} */ (open.find((field) => 'select' in field
      && starters.has(String(/** @type {HTMLInputElement} */ (field).value).trim())));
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

  // Let fields handle Escape first. Reset the draft before moving focus so blur sees only the stored values.
  // Escape on Apply, Delete block or Apply layout, where Tab from a last field stops, goes back to the block too.
  panel.addEventListener('keydown', (event) => {
    const target = /** @type {Element} */ (event.target);
    if (event.defaultPrevented || event.key !== 'Escape' || event.isComposing || event.keyCode === 229
      || !target.closest(`${FIELD}, ${BUTTONS}, [data-slot=agility-place-disclosure]`)) return;
    const [id, other] = editor.selected;
    if (!id || other || !(keepsWords(panel, target) || discard())) return;
    event.preventDefault();
    event.stopPropagation();
    if (!editor.focusBlock(id)) return;
    const block = doc.activeElement;
    if (block?.getAttribute('data-block-id') === id && block.getBoundingClientRect().top < 0) {
      block.scrollIntoView?.({ block: 'center' });
    }
  });
}
