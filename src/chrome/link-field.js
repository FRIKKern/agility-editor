// The link field: one address for the words selected in an open paragraph (decision 0011). It stands under the words,
// or over them when there is no room, and the text box stays open behind it. Windows under NARROW wait for the field
// in the panel. Structure is inline, as layout.css is at its byte budget; colour and type are BarkUI's.
import { fieldIssue } from '../core/block-content.js';
import { completeAddressBox, prepareAddressBox } from './address-box.js';
import { createChromeButton } from './button.js';

export const NARROW = 640;
const WIDTH = 420, GAP = 8, EDGE = 16;
const EMPTY = 'Link address cannot be empty.', REFUSED = 'This address cannot be used here.';
const MARKUP = '<ui-field data-slot="field"><ui-field-label data-slot="field-label">Link address</ui-field-label>'
  + '<ui-input><input data-slot="input" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"'
  + ' aria-label="Link address" placeholder="https://example.com"></ui-input>'
  // BarkUI's look by its slot, not its element: <ui-field-error> takes away words that are put in it from outside.
  + '<p data-slot="field-error" role="alert" style="margin:0" hidden></p></ui-field>';
let errors = 0;

/** @typedef {{ top: number, bottom: number, left: number, right: number }} Box */

/** Where the field goes: under the last line of the words, over the first when the room below is short, never on them,
 * and ending inside the paragraph's own lines. @param {Box[]} lines the selected words, line by line
 * @param {Box} column the paragraph @param {{ width: number, height: number }} field
 * @param {{ width: number, floor: number }} room the window's width and what ends it below */
export function linkFieldPlace(lines, column, field, room) {
  const first = lines[0], last = lines[lines.length - 1];
  const under = room.floor - EDGE - last.bottom - GAP, over = first.top - GAP - EDGE;
  const below = under >= field.height || under >= over;
  const end = Math.min(Math.max(column.right, column.left + field.width), room.width - EDGE);
  return { left: Math.max(EDGE, Math.min((below ? last : first).left, end - field.width)),
    top: below ? last.bottom + GAP : first.top - GAP - field.height };
}

/** @param {{ box: HTMLElement, range: Range, href: string, save: (href: string) => boolean, remove: () => void,
 *   typed: (differs: boolean) => void, closed: (how: 'saved' | 'cancelled' | 'left') => void }} options `typed` hears
 *   whether the address differs from the link's. `closed` runs once, after the field is gone */
export function openLinkField({ box, range, href, save, remove, typed, closed }) {
  const doc = box.ownerDocument, win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const root = box.closest('bp-agility') ?? doc.body, column = box.parentElement ?? box;
  const field = doc.createElement('div'), shade = doc.createElement('div');
  // Named as the text box is, which says for both whether anything is unsaved (`typed`).
  field.dataset.slot = 'agility-text';
  field.dataset.agilityUnsaved = 'false';
  field.setAttribute('role', 'dialog');
  field.setAttribute('aria-label', href ? 'Edit link' : 'Add link');
  field.style.cssText = 'position:fixed;z-index:3;box-sizing:border-box;display:grid;gap:calc(var(--ui-spacing)*3);'
    + `width:min(${WIDTH}px,calc(100vw - ${2 * EDGE}px));padding:calc(var(--ui-spacing)*4);`
    + 'border:1px solid var(--ui-input);border-radius:calc(var(--ui-radius)*1.5);background:var(--ui-background);'
    + 'color:var(--ui-foreground);box-shadow:var(--ui-shadow);font-family:var(--ui-font-sans)';
  const parts = doc.importNode(new DOMParser().parseFromString(MARKUP, 'text/html').body, true);
  const frame = /** @type {HTMLElement} */ (parts.firstElementChild);
  const input = /** @type {HTMLInputElement} */ (parts.querySelector('input'));
  const error = /** @type {HTMLElement} */ (parts.querySelector('[data-slot=field-error]'));
  frame.style.width = input.style.width = '100%';
  // The page draws every placeholder in full ink. Here an example must not look like an address, so it is dimmed.
  field.style.setProperty('--agility-ink', 'var(--ui-foreground)');
  input.style.color = 'var(--agility-ink)';
  input.style.setProperty('--ui-foreground', 'var(--ui-muted-foreground)');
  error.id = `agility-link-error-${++errors}`;
  input.value = href;
  const say = (/** @type {string} */ issue) => {
    error.textContent = issue;
    error.hidden = !issue;
    frame.toggleAttribute('invalid', Boolean(issue));
    input.toggleAttribute('data-invalid', Boolean(issue));
    if (issue) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error.id);
      input.focus();
    } else for (const name of ['aria-invalid', 'aria-describedby']) input.removeAttribute(name);
    place();
  };
  let open = true;
  const close = (/** @type {'saved' | 'cancelled' | 'left'} */ how) => {
    if (!open) return;
    open = false;
    win.removeEventListener('scroll', place, true);
    win.removeEventListener('resize', place);
    win.removeEventListener('pointerdown', pressed, true);
    field.remove();
    shade.remove();
    closed(how);
  };
  // Under the address with https:// put in front. The field stays open so the author sees it, and says what stores it.
  const next = doc.createElement('p');
  next.dataset.slot = 'agility-address-next';
  next.setAttribute('role', 'status');
  next.style.cssText = 'margin:0;font-size:0.8125rem;line-height:1.4';
  next.hidden = true;
  const submit = () => {
    input.focus(); // Also after a press on the button, and first: focus takes the box's note away.
    if (completeAddressBox(input)) {
      next.hidden = false;
      next.textContent = `Press Enter or ${href ? 'Save link' : 'Add link'} to use it.`;
      place();
      return;
    }
    const value = input.value.trim(), issue = value ? fieldIssue('href', value) : EMPTY;
    if (issue) say(issue);
    else if (value === href) close('cancelled');
    else if (save(value)) close('saved');
    else say(REFUSED);
  };
  const row = doc.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;width:100%;gap:calc(var(--ui-spacing)*2)';
  const button = (/** @type {string} */ label, /** @type {() => void} */ run) => {
    const made = createChromeButton(doc, label, run);
    made.setDisabled(false);
    row.append(made.host);
    return made;
  };
  button(href ? 'Save link' : 'Add link', submit).slot.dataset.variant = 'solid';
  button('Cancel', () => close('cancelled'));
  if (href) {
    // By itself on the right. A button's own box is its inner part, so the room before it is an element.
    const room = doc.createElement('span');
    room.style.flex = '1';
    row.append(room);
    button('Remove link', () => { remove(); close('saved'); });
  }
  frame.append(next);
  field.append(frame, row);
  prepareAddressBox(input); // before this field's own listener: its note is gone when the field finds its place

  function place() {
    if (!open || !box.isConnected) return;
    const lines = [...range.getClientRects?.() ?? []].filter((r) => r.width && r.height);
    if (!lines.length) return;
    // Inverted words, as a pressed button's, in either scheme. The browser drops its own mark once the field has focus.
    shade.replaceChildren(...lines.map(({ left, top, width, height }) => {
      const mark = doc.createElement('div');
      mark.style.cssText = 'position:fixed;z-index:2;pointer-events:none;-webkit-backdrop-filter:invert(1);'
        + `backdrop-filter:invert(1);left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
      return mark;
    }));
    // While a block is selected the panel can be a sheet over the bottom of the window (index.html).
    const sheet = doc.querySelector('.inspector'), look = sheet && win.getComputedStyle(sheet);
    const top = look?.position === 'sticky' && look.bottom !== 'auto' ? sheet.getBoundingClientRect().top : Infinity;
    const spot = linkFieldPlace(lines, column.getBoundingClientRect(), field.getBoundingClientRect(),
      { width: doc.documentElement.clientWidth, floor: Math.min(top, win.innerHeight) });
    field.style.left = `${spot.left}px`;
    field.style.top = `${spot.top}px`;
  }
  // A press outside only closes the field. On the page it does nothing more, so the words are selected again.
  function pressed(/** @type {PointerEvent} */ ev) {
    const target = /** @type {Element | null} */ (ev.target);
    if (field.contains(target)) return;
    if (target?.closest?.('[data-slot="agility-canvas"], [data-link-opener]')) {
      const stop = (/** @type {Event} */ next) => { next.preventDefault(); next.stopImmediatePropagation(); };
      stop(ev);
      win.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => win.removeEventListener('click', stop, true), 1000);
    }
    close('cancelled');
  }
  input.addEventListener('input', () => {
    if (!error.hidden) say('');
    if (!next.hidden) { next.hidden = true; next.textContent = ''; place(); }
    typed(input.value.trim() !== href);
  });
  field.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Escape') { ev.preventDefault(); close('cancelled'); return; }
    if (ev.key === 'Enter' && ev.target === input) { ev.preventDefault(); if (!ev.repeat) submit(); return; }
    if (ev.key !== 'Tab') return;
    const stops = [input, ...row.querySelectorAll('[data-slot="button"]')];
    const at = stops.indexOf(/** @type {HTMLInputElement} */ (doc.activeElement));
    const next = stops[(at + (ev.shiftKey ? -1 : 1) + stops.length) % stops.length];
    ev.preventDefault();
    /** @type {HTMLElement} */ (next).focus();
  });
  field.addEventListener('focusout', (ev) => {
    const to = /** @type {Node | null} */ (ev.relatedTarget);
    if (open && !field.contains(to) && doc.hasFocus() && (to || doc.activeElement === doc.body)) {
      // A press on the field's own ground takes focus from the address and gives it to nothing.
      if (!to) queueMicrotask(() => { if (open) input.focus(); });
      else close('left');
    }
  });
  root.append(shade, field);
  win.addEventListener('scroll', place, { capture: true, passive: true });
  win.addEventListener('resize', place);
  win.addEventListener('pointerdown', pressed, true);
  input.focus({ preventScroll: true });
  input.select();
  place();
  return { contains: (/** @type {Node | null} */ node) => field.contains(node), close: () => close('left') };
}
