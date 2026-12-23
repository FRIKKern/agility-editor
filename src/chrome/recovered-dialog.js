// The dialog with the texts that have no place on the page any more (../element/recovered-text.js): why each lost it,
// all its words, Copy text and Remove. A text that is removed can be had back until the dialog is closed.
import { BUTTON_WRAP } from './button.js';
import { focusInView, keepFocusInView } from './focus-in-view.js';

/** `copied`: it is on the clipboard. `removed`: it goes when the dialog is closed, and can be had back until then.
 * @typedef {{ name: string, why: string, text: string, copied?: boolean, removed?: boolean }} Recovered */
/** @typedef {{ title: string, changed: () => void, opened: () => void, closed: () => HTMLElement | null }} Hooks
 * `closed` takes away what was removed, and returns the button that opened the dialog, if it is still there. */
/** An open text on the canvas stays open while focus is in what has this (../canvas/text-edit.js). */
const KEEPS_TEXT = 'data-agility-keeps-text';
const NEAR = 'calc(var(--ui-spacing, 0.25rem)*2)';
let ids = 0;

/** @param {Document} doc @param {Recovered[]} texts the newest first @param {Hooks} hooks */
export function recoveredDialog(doc, texts, { title, changed, opened, closed }) {
  /** @param {string} tag @param {Record<string, string>} attrs @param {Node[] | [string]} kids */
  const make = (tag, attrs = {}, ...kids) => {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    if (typeof kids[0] === 'string') node.textContent = kids[0];
    else node.append(...kids);
    return node;
  };
  const button = (/** @type {string} */ label, /** @type {Record<string, string>} */ more = {}) =>
    make('ui-button', {}, make('button', { type: 'button', 'data-slot': 'button', style: BUTTON_WRAP, ...more },
      label));
  const press = (/** @type {Element} */ host) => /** @type {HTMLElement} */ (host.firstElementChild);
  const about = make('ui-dialog-description', { 'data-slot': 'dialog-description' },
    'This text isn’t on the page. Copy what you want to use.');
  // This scrolls by itself, so Close is always in view. It has focus first: on a button further down, large text would
  // hide what the text is.
  const list = make('div', { 'data-slot': 'agility-recovered-list', tabindex: '0', role: 'group', 'aria-label': 'Texts',
    style: 'display:grid;gap:calc(var(--ui-spacing, 0.25rem)*5);overflow-y:auto;overscroll-behavior:contain;'
      + 'max-block-size:max(6rem, calc(100dvh - 18rem));padding:4px' });
  // The fade the panel has over its Apply (index.html): more is below.
  const fade = make('div', { 'data-slot': 'agility-recovered-fade', 'aria-hidden': 'true',
    style: 'position:absolute;inset:auto 0 0;block-size:2rem;pointer-events:none;opacity:0;'
      + 'background:linear-gradient(transparent, var(--ui-background))' });
  const shade = () => {
    fade.style.opacity = `${Math.max(0, Math.min(1, (list.scrollHeight - list.clientHeight - list.scrollTop) / 32))}`;
  };
  list.append(about);
  const view = make('div', { style: 'position:relative;min-inline-size:0;margin:-4px' }, list, fade);
  list.addEventListener('scroll', shade);
  const Sized = doc.defaultView?.ResizeObserver, sized = Sized && new Sized(shade);
  sized?.observe(list);
  const close = make('ui-dialog-close', {}, button('Close'));
  const panel = make('ui-dialog-content', { 'data-slot': 'dialog-content', 'final-focus': 'none', hidden: '',
    'initial-focus': '[data-slot="agility-recovered-list"]',
    [KEEPS_TEXT]: '' }, make('ui-dialog-title', { 'data-slot': 'dialog-title' }, title),
  view,
  make('div', { 'data-dialog-actions': '' }, close));
  const root = /** @type {HTMLElement & { open?: boolean }} */ (make('ui-dialog', { 'data-slot': 'dialog' },
    make('ui-dialog-backdrop', { 'data-slot': 'dialog-backdrop', hidden: '' }), panel));
  keepFocusInView(root);
  // Undo is the page's, which the dialog covers. Here it is the button beside what was removed.
  panel.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && /^[zy]$/i.test(event.key)) event.stopPropagation();
  });

  /** @param {Recovered} text */
  function row(text) {
    const id = `agility-recovered-${++ids}`, says = { 'aria-describedby': id };
    const why = make('h3', { id, style: 'margin:0;font-size:0.875rem;font-weight:600' }, `${text.name}: ${text.why}.`);
    const words = make('p', { dir: 'auto', 'data-slot': 'agility-recovered-text',
      style: 'margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text' }, text.text);
    const copy = button('Copy text', says), remove = button('Remove', says), back = button('Undo', says);
    const said = make('p', { role: 'status', style: 'margin:0' });
    const flex = `display:flex;flex-wrap:wrap;align-items:center;gap:${NEAR}`;
    const acts = make('div', { style: flex }, copy, remove, said);
    const gone = make('div', { style: flex }, make('span', {}, 'Removed.'), back);
    const whole = make('section', { 'aria-labelledby': id, style: `display:grid;gap:${NEAR}` }, why, words, acts);
    press(copy).addEventListener('click', async () => {
      said.textContent = '';
      try {
        await doc.defaultView.navigator.clipboard.writeText(text.text);
        text.copied = true;
        said.textContent = 'Copied.';
        changed();
      } catch {
        said.textContent = 'Couldn’t copy. Select the text and copy it yourself.';
      }
    });
    const turn = (/** @type {boolean} */ removed) => {
      text.removed = removed;
      whole.replaceChildren(why, ...removed ? [gone] : [words, acts]);
      press(removed ? back : remove).focus();
      changed();
      shade();
    };
    press(remove).addEventListener('click', () => turn(true));
    press(back).addEventListener('click', () => turn(false));
    return whole;
  }

  /** @type {HTMLElement | null} */ let from = null;
  /** The open text the author came from: a redraw meanwhile puts it back as a new one, with its caret. */
  const textAt = (/** @type {string | undefined} */ id) => {
    const boxes = /** @type {NodeListOf<HTMLElement> | undefined} */ (
      root.parentElement?.querySelectorAll('[data-slot="agility-text"]'));
    return id === undefined ? null : [...boxes ?? []].find((box) => idOf(box) === id);
  };
  const idOf = (/** @type {Element | null} */ box) => box?.matches('[data-slot="agility-text"]')
    ? box.closest('[data-block-id]')?.getAttribute('data-block-id') ?? undefined : undefined;
  /** @type {string | undefined} */ let inBlock;
  let shown = false;
  root.addEventListener('openchange', (event) => {
    if (event.target !== root || /** @type {CustomEvent} */ (event).detail?.value !== false) return;
    const opener = closed(), was = from?.isConnected ? from : textAt(inBlock);
    from = null;
    shown = false;
    list.replaceChildren(about);
    // Back to where the author was: an open text has kept its caret.
    if (was && (opener || !was.closest('[data-slot="agility-recovered"]'))) return focusInView(was);
    const canvas = /** @type {HTMLElement | null | undefined} */ (
      root.parentElement?.querySelector('[data-slot="agility-canvas"]'));
    (opener ?? canvas?.querySelector('[data-block-id][tabindex="0"]') ?? canvas)?.focus?.();
  });
  return {
    root,
    open() {
      from = doc.activeElement === doc.body ? null : /** @type {HTMLElement | null} */ (doc.activeElement);
      inBlock = idOf(from);
      list.replaceChildren(about, ...texts.map(row));
      shown = root.open = true;
      opened();
      shade();
    },
    /** One more has come. If the dialog is open it is put first there, and nothing else in it changes.
     * @param {Recovered} text */
    added(text) { if (shown) { about.after(row(text)); shade(); } },
  };
}
