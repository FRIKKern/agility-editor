// View, the menu in the editor's bar for what an author seldom uses and what only changes how the page is shown. It is
// a popover under its button, like More and + Block, so nothing moves when it opens. Its button says what is switched
// on in it, in a place of one size, so nothing moves then either: the next press lands where the author aims.
import { ROW_HEIGHT, rowHeight, TRIGGER } from './calm-bar.js';
import { stitch } from './panel-add.js';

const XHTML = 'http://www.w3.org/1999/xhtml';
export const MISSING = 'Agility: View needs BarkUI\'s popover part, which this page has not loaded, so it cannot open. '
  + 'Load it with the other parts (docs/SDK.md, "Mount a workspace").';
export const PHONE = '(width < 600px)';
// Under its button by 8 px, its start edge on the button's, kept 16 px inside the window.
const PLACEMENT = { side: 'bottom', align: 'start', 'side-offset': '8', 'collision-padding': '16' };
// It stands last of the buttons and grows to its right. A phone's row gives it what is left. A wider one keeps room for
// all that can be on: "View: test text, 768 px, grid", so what is said after it always begins in one place.
const ROOM = { flex: 'none', inlineSize: '13rem', minInlineSize: '0', marginInlineStart: '' };
// 4 px more than the row's own gap, so its focus ring doesn't touch Redo.
const PHONE_ROOM = { flex: '1 1 2.75rem', inlineSize: '', minInlineSize: '0', marginInlineStart: '4px' };

/** @param {Document} doc @param {string} name */
export function menu(doc, name) {
  const popover = /** @type {HTMLElement & { open?: boolean }} */ (doc.createElement('ui-popover'));
  popover.dataset.slot = 'agility-view';
  const trigger = doc.createElement('ui-popover-trigger');
  const button = /** @type {HTMLButtonElement} */ (doc.createElementNS(XHTML, 'button'));
  Object.assign(button, { type: 'button', textContent: name, title: 'Preview width, grid guides and test text' });
  button.dataset.slot = 'button';
  // One line, cut at the end where a large text or a narrow window leaves too little.
  Object.assign(button.style, TRIGGER, { display: 'block', maxInlineSize: '100%', overflow: 'hidden',
    textOverflow: 'ellipsis', whiteSpace: 'nowrap', blockSize: ROW_HEIGHT });
  const unstitch = stitch(button);
  trigger.append(button);
  const content = doc.createElement('ui-popover-content');
  for (const [key, value] of Object.entries(PLACEMENT)) content.setAttribute(key, value);
  content.style.cssText = 'box-sizing:border-box;min-inline-size:0;max-inline-size:calc(100vw - 32px);'
    + 'max-block-size:var(--available-height, 100dvh);overflow-y:auto';
  // The part turns a menu that is too high up over its button, where it covered the header at large text on a phone.
  // One that has some room below stays there and scrolls inside.
  button.addEventListener('click', () => {
    const free = Math.floor(doc.documentElement.clientHeight - button.getBoundingClientRect().bottom) - 24;
    content.style.maxBlockSize = free < 200 ? 'var(--available-height, 100dvh)' : `${free}px`;
  }, true);
  // Shut until the part opens it: without the part, it would lie open in the bar.
  content.hidden = true;
  const title = doc.createElement('ui-popover-title');
  title.textContent = name;
  const tools = doc.createElement('div');
  tools.dataset.slot = 'agility-viewport-tools';
  tools.style.cssText = 'display:grid;gap:calc(var(--ui-spacing, 0.25rem)*4);justify-items:start';
  content.append(title, tools);
  popover.append(trigger, content);
  const stop = tellIfMissing(doc);

  /** @type {string[]} */ let on = [], onPhone = on;
  const phone = doc.defaultView?.matchMedia?.(PHONE);
  const draw = () => {
    Object.assign(popover.style, { display: 'block' }, phone?.matches ? PHONE_ROOM : ROOM);
    button.style.paddingInline = phone?.matches ? 'calc(var(--ui-spacing, 0.25rem)*1.5)' : TRIGGER.paddingInline;
    // A phone has room for the first alone; the rest is heard, and is in the menu.
    const all = phone?.matches ? onPhone : on, seen = phone?.matches ? all.slice(0, 1) : all;
    const words = seen.length ? `${name}: ${seen.join(', ')}` : name;
    if (button.textContent !== words) button.textContent = words;
    // Never a part of a word: where they don't fit, how many are on.
    const cut = seen.length > 0 && button.scrollWidth > button.clientWidth;
    if (cut) button.textContent = `${name} (${all.length})`;
    if (cut || seen.length < all.length) button.setAttribute('aria-label', `${name}: ${all.join(', ')}`);
    else button.removeAttribute('aria-label');
  };
  draw();
  phone?.addEventListener?.('change', draw);
  // Its room changes with the window and the size of the text.
  const Sized = doc.defaultView?.ResizeObserver, sized = Sized && new Sized(draw);
  sized?.observe(popover);
  return {
    popover, button, tools,
    /** @param {string[]} next what is switched on, the most important first
     * @param {string[]} [small] the same on a phone */
    say(next, small = next) { on = next; onPhone = small; draw(); },
    destroy() {
      sized?.disconnect();
      phone?.removeEventListener?.('change', draw);
      stop();
      unstitch();
      popover.open = false;
    },
  };
}

/** One warning to the app's builder when the part View opens with is missing. Undo and Wide/Compact work without it.
 * It is asked a while after the page has loaded, as an app may load its parts late. @param {Document} doc */
function tellIfMissing(doc) {
  const win = doc.defaultView;
  let timer = 0;
  const ask = () => { timer = win.setTimeout(() => {
    if (!win.customElements.get('ui-popover')) win.console.warn(MISSING);
  }, 2000); };
  if (!win?.customElements) return () => {};
  if (doc.readyState === 'complete') ask();
  else win.addEventListener('load', ask, { once: true });
  return () => { win.removeEventListener('load', ask); win.clearTimeout(timer); };
}

/** A control under its name. @param {Document} doc @param {string} name @param {HTMLElement} control */
export function named(doc, name, control) {
  const field = doc.createElement('div');
  field.style.cssText = 'display:grid;gap:calc(var(--ui-spacing, 0.25rem)*1.5);justify-items:start;'
    + 'max-inline-size:100%';
  // The control has the name itself, for a screen reader.
  const label = doc.createElement('span');
  label.textContent = name;
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'font-size:0.8125rem;line-height:1.25';
  field.append(label, control);
  return field;
}

/** A named choice in one row, one item per value.
 * @param {Document} doc @param {string} name @param {readonly (readonly [string, string])[]} choices value, words */
export function choice(doc, name, choices) {
  const control = /** @type {import('./value-part.js').ValuePart} */ (doc.createElement('ui-segmented-control'));
  control.dataset.slot = 'segmented-control';
  control.setAttribute('aria-label', name);
  control.style.flexWrap = 'wrap';
  rowHeight(control);
  const indicator = doc.createElement('ui-segmented-control-indicator');
  indicator.dataset.slot = 'segmented-control-indicator';
  control.append(indicator);
  /** @type {Map<string, HTMLElement>} */ const items = new Map();
  for (const [value, words] of choices) {
    const item = doc.createElement('ui-segmented-control-item');
    item.dataset.slot = 'segmented-control-item';
    item.setAttribute('value', value);
    item.textContent = words;
    control.append(item);
    items.set(value, item);
  }
  return { control, items };
}
