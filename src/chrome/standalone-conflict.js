// A save the server refused because the page changed somewhere else gets a way forward, under the save status: Load
// the newer version (after a confirm that says the unsaved edit is lost for good) and Copy my edit, which puts the
// words not yet saved on the clipboard first. Overwriting the other version is not offered. Publish request waits
// with its reason while the conflict stands, as do Check page's hint in Proof and Reset in More, whose reset would
// drop the newer version too. When the line appears, focus moves to it and its buttons scroll whole into view. Load
// moves focus to the page's first block, Copy keeps it. With no unsaved edit (a Reset, its Redo or Undo reset
// refused), Copy is hidden and Load asks nothing; an edit made after that is unsaved as a refused save's is, so Copy
// shows and leaving the page warns. The buttons' words wrap at large text, and focus stays in view in the dialog.

import { WRITING } from '../canvas/open-box.js';
import { BUTTON_WRAP } from './button.js';
import { focusInView, keepFocusInView } from './focus-in-view.js';

/** @typedef {import('./standalone-shell.js').Draft} Draft */
/** @typedef {import('./standalone-shell.js').Section} Section */
/** @typedef {{ load: () => Promise<Draft | undefined>, saved: () => Draft | undefined,
 *   hold?: (why: string) => void }} ConflictHooks */

/** Publish request's and Reset's reason while the conflict stands (history-view.js words Publish request's). */
export const HELD = 'Load the newer version first';
export const LOST = 'Your unsaved edit will be lost. This can’t be undone. Copy my edit keeps its words first.';
const WORDS = ['heading', 'title', 'text', 'content', 'body', 'alt', 'caption', 'attribution', 'items', 'slots'];
const LINKS = new Set(['action', 'button', 'link']);

/** A block's words, one part a line: its text, a link's label, nested items and slots. @param {unknown} value
 * @returns {string[]} */
function wordsOf(value) {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(wordsOf);
  if (!value || typeof value !== 'object') return [];
  const node = /** @type {Record<string, unknown>} */ (value);
  const keys = LINKS.has(String(node.type)) ? ['label', ...WORDS] : WORDS;
  return keys.flatMap((key) => wordsOf(node[key]));
}

/** What Copy my edit copies: the one block that differs from the saved page, or the whole page as plain text when
 * no single block does (a move, a delete, or several edits). @param {Section | null} page @param {Section} [saved] */
export function unsavedText(page, saved) {
  const before = new Map(saved?.blocks.map((block) => [block.id, JSON.stringify(block)]));
  const blocks = page?.blocks ?? [];
  const changed = blocks.filter((block) => before.get(block.id) !== JSON.stringify(block));
  const one = changed.length === 1 && wordsOf(changed[0]).join('\n');
  return one || blocks.map((block) => wordsOf(block).join('\n')).filter(Boolean).join('\n\n');
}

/** @param {Document} doc @param {string} tag @param {Record<string, string>} attrs @param {(Node | string)[]} kids */
function make(doc, tag, attrs = {}, ...kids) {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...kids);
  return node;
}

/** @param {import('./standalone-shell.js').ShellEditor} el @param {HTMLElement} retry @param {ConflictHooks} hooks */
export function mountConflict(el, retry, hooks) {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  const button = (/** @type {string} */ label, /** @type {Record<string, string>} */ more = {}) => make(doc, 'button',
    { type: 'button', 'data-slot': 'button', style: BUTTON_WRAP, ...more }, label);
  const loadButton = button('Load the newer version');
  const load = make(doc, 'ui-button', { id: 'load-newer', 'focusable-when-disabled': '' }, loadButton);
  const copy = make(doc, 'ui-button', { id: 'copy-edit', 'focusable-when-disabled': '' }, button('Copy my edit'));
  const note = make(doc, 'p', { role: 'status' });
  const wrap = make(doc, 'div', { 'data-slot': 'agility-conflict',
    style: 'display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin: 0 1rem 1.75rem;' },
  load, copy, note);
  const close = (/** @type {string} */ label, value = '') => make(doc, 'ui-dialog-close', value ? { value } : {},
    make(doc, 'ui-button', {}, button(label, value ? { 'data-variant': 'destructive' } : {})));
  const dialog = /** @type {HTMLElement & { open?: boolean }} */ (make(doc, 'ui-dialog', { 'data-slot': 'dialog' },
    make(doc, 'ui-dialog-backdrop', { 'data-slot': 'dialog-backdrop', hidden: '' }),
    make(doc, 'ui-dialog-content', { 'data-slot': 'dialog-content', 'final-focus': 'none', hidden: '' },
      make(doc, 'ui-dialog-title', { 'data-slot': 'dialog-title' }, 'Load the newer version?'),
      make(doc, 'ui-dialog-description', { 'data-slot': 'dialog-description' }, LOST),
      make(doc, 'div', { 'data-dialog-actions': '' }, close('Cancel'),
        close('Load the newer version', 'load')))));
  wrap.hidden = true;
  retry.after(wrap, dialog);
  keepFocusInView(dialog);
  const reset = doc.getElementById('reset');
  const resetButton = reset?.querySelector?.('button');
  const resetTitle = resetButton?.title ?? '';
  // Under Reset in More, as Publish request's reason is under it; the button's title says it to a screen reader.
  const held = make(doc, 'small', { id: 'reset-held', 'aria-hidden': 'true', style: 'display: block' }, HELD);
  held.hidden = true;
  reset?.after(held);
  let locked = false;
  let standing = false;
  const fieldChange = () => JSON.stringify([el.fields, el.values]) !==
    JSON.stringify([hooks.saved()?.fields, hooks.saved()?.values]);
  const unsaved = () => fieldChange() || JSON.stringify(el.section) !== JSON.stringify(hooks.saved()?.section);
  /** @param {BeforeUnloadEvent} event */
  const warn = (event) => { event.preventDefault(); event.returnValue = true; };
  // The page holds an edit the server hasn't got: Copy my edit offers its words, and leaving the page warns.
  const track = () => {
    const mine = standing && unsaved();
    copy.hidden = !mine;
    win[mine ? 'addEventListener' : 'removeEventListener']('beforeunload', warn);
  };
  // While the conflict stands the shell saves nothing (standalone-shell.js), so each edit is checked here.
  el.addEventListener('bp-agility:ops', track);

  load.addEventListener('action', () => {
    if (locked) return;
    track();
    if (unsaved()) dialog.open = true;
    else void loadNewer();
  });
  dialog.addEventListener('openchange', async (event) => {
    const { value, returnValue } = /** @type {CustomEvent} */ (event).detail ?? {};
    if (value !== false) return;
    if (returnValue !== 'load') return void focusInView(loadButton);
    await loadNewer();
  });
  async function loadNewer() {
    const draft = await hooks.load();
    // A load that failed keeps the page; the save status says why, and Load stays where focus was.
    if (!draft) return void focusInView(loadButton);
    const first = draft.section.blocks[0];
    if (!first || !el.focusBlock(first.id)) el.focus();
  }
  copy.addEventListener('action', async () => {
    note.textContent = '';
    const text = fieldChange() ? JSON.stringify({ section: el.section, fields: el.fields, values: el.values })
      : unsavedText(el.section, hooks.saved()?.section);
    if (!text) return void (note.textContent = 'Nothing to copy: the page has no words.');
    try {
      await doc.defaultView.navigator.clipboard.writeText(text);
      note.textContent = 'Copied.';
    } catch {
      note.textContent = 'Couldn’t copy. Select the words on the page and copy them yourself.';
    }
  });

  return {
    /** Shows the way forward while the conflict stands, and holds Publish request with its reason.
     * @param {boolean} on @param {boolean} busy */
    sync(on, busy) {
      locked = busy;
      standing = on;
      if (on) el.setAttribute('draft-unsaved', 'conflict');
      const appears = on && wrap.hidden;
      if (wrap.hidden === on) note.textContent = '';
      wrap.hidden = !on;
      load.toggleAttribute('disabled', busy);
      copy.toggleAttribute('disabled', busy);
      reset?.toggleAttribute('disabled', busy || on);
      held.hidden = !on;
      if (resetButton) resetButton.title = on ? HELD : resetTitle;
      hooks.hold?.(on ? `${HELD}, then run Check page.` : '');
      track();
      // Nobody who is writing loses the caret, and the letters after it. The line is announced as it stands.
      if (!appears || doc.activeElement?.closest?.(WRITING)) return;
      // At phone width the line sits at the top of the page, far above the block being edited.
      const region = doc.getElementById('draft-error');
      region?.focus();
      if (wrap.getBoundingClientRect().bottom > doc.defaultView.innerHeight) wrap.scrollIntoView({ block: 'end' });
    },
  };
}
