// The words are for writing, and this is for holding the block: six dots just outside what is seen of it, at its first
// line, for the mouse. A click chooses the block, a drag moves it, Shift and a click add it to those chosen. It stands
// in the block, as the handles of its size do, so the press is the block's own (pointer.js). With several chosen it
// stands by the first of them and moves all. It is away while the author writes, until the mouse moves, and never comes
// on a page that can't be edited. By key Escape chooses the block, so it is no Tab stop.
import { stepName } from '../model/block-said.js';
import { liveBlock } from './canvas-focus.js';
import { wordLines } from './caret-at.js';

/** What the mouse can hit, with the dots in the middle, and the room from there to what is seen, in px. */
const SIZE = 28, WIDE = 10, HIGH = 16, APART = 8;
// Over its block's neighbours, and under a drag's dashed box (layout.css).
const LOOK = `position:absolute;z-index:2147483645;box-sizing:border-box;width:${SIZE}px;height:${SIZE}px;margin:0;`
  + 'padding:0;border:0;border-radius:var(--ui-radius,0.375rem);display:grid;place-items:center;cursor:grab;'
  + 'touch-action:none;user-select:none';
const SVG = 'http://www.w3.org/2000/svg';

/** @param {Document} doc */
function dots(doc) {
  const svg = doc.createElementNS(SVG, 'svg'), path = doc.createElementNS(SVG, 'path');
  for (const [name, value] of Object.entries({ width: WIDE, height: HIGH, viewBox: `0 0 ${WIDE} ${HIGH}`,
    'aria-hidden': 'true' })) svg.setAttribute(name, `${value}`);
  // A round line without length is a dot.
  path.setAttribute('d', [2, 8].flatMap((x) => [2, 8, 14].map((y) => `M${x} ${y}h0`)).join(''));
  path.setAttribute('style', 'stroke:currentColor;stroke-width:3;stroke-linecap:round');
  svg.append(path);
  return svg;
}

/** Puts `handle` beside what is seen of `node`: its first word, a list's markers, a picture's upper corner. An open
 * text has the place of its words. @param {HTMLElement} node @param {HTMLElement} handle */
function place(node, handle) {
  const seen = node.firstElementChild ?? node;
  const words = /^(p|h\d|blockquote)$/.test(seen.localName), lines = words || /^[uo]l$/.test(seen.localName)
    ? wordLines(seen) : [];
  const text = node.querySelector('[data-slot="agility-text"]');
  const whole = words && text ? text : seen, around = whole.getBoundingClientRect();
  const drawn = words && lines.length ? lines : [around], block = node.getBoundingClientRect();
  const from = whole.localName === 'blockquote' ? whole.firstElementChild ?? whole : whole;
  const css = node.ownerDocument.defaultView?.getComputedStyle(from), rtl = css?.direction === 'rtl';
  const high = words && parseFloat(css?.lineHeight ?? '') || SIZE;
  const first = lines[0] ?? { top: around.top, bottom: Math.min(around.bottom, around.top + high) };
  const edge = rtl ? Math.max(...drawn.map((line) => line.right)) : Math.min(...drawn.map((line) => line.left));
  // Nearer where the window ends, as in the outermost column, but never on the words.
  const room = (rtl ? node.ownerDocument.documentElement.clientWidth - edge : edge) - SIZE;
  const apart = Math.max(0, Math.min(APART, room)), left = rtl ? edge + apart : edge - apart - SIZE;
  handle.style.left = `${left - block.left - node.clientLeft}px`;
  handle.style.top = `${(first.top + first.bottom - SIZE) / 2 - block.top - node.clientTop}px`;
}

/** @typedef {import('../model/types.js').Block} Block */
/** @param {HTMLElement} canvas
 * @param {{ locked: () => boolean, chosen: () => string[], choose: (id: string) => unknown,
 *   block: (id: string) => Block | undefined, fields: () => import('../model/bound-display.js').FieldTitles }} host */
export function blockHandle(canvas, host) {
  const doc = canvas.ownerDocument;
  /** @type {HTMLElement | undefined} */ let handle;
  let last = '', held = false;
  const paint = (/** @type {boolean} */ over) => {
    if (!handle) return;
    handle.style.color = over ? 'var(--ui-foreground)' : 'var(--ui-muted-foreground)';
    handle.style.background = over ? 'var(--ui-muted)' : 'transparent';
  };
  const away = () => { handle?.remove(); };
  const make = () => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.tabIndex = -1;
    button.dataset.grip = '';
    button.title = 'Drag to move. Click to choose.';
    button.style.cssText = LOOK;
    button.append(dots(doc));
    button.addEventListener('pointerenter', () => paint(true));
    button.addEventListener('pointerleave', () => paint(false));
    button.addEventListener('pointerdown', () => { held = true; });
    // The block gets the focus, never the handle.
    button.addEventListener('mousedown', (ev) => ev.preventDefault());
    // A screen reader's own press comes without the mouse's.
    button.addEventListener('click', (ev) => {
      if (!ev.detail) host.choose(button.parentElement?.dataset.blockId ?? '');
    });
    return button;
  };
  /** The block that is carried turns pale. The handle stands where it stood, dark: it goes out of the block. */
  const carried = () => {
    paint(true);
    if (!handle?.parentElement?.dataset.blockId || !canvas.querySelector('[data-slot="agility-ghost"]')) return;
    const from = handle.getBoundingClientRect(), to = canvas.getBoundingClientRect();
    handle.style.left = `${from.left - to.left - canvas.clientLeft}px`;
    handle.style.top = `${from.top - to.top - canvas.clientTop}px`;
    canvas.append(handle);
  };
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, () => {
      if (held) paint(false);
      if (held && handle?.parentElement === canvas) away();
      held = false;
    });
  }
  canvas.addEventListener('pointermove', (ev) => {
    if (held && ev.buttons) { carried(); return; }
    if (ev.pointerType !== 'mouse' || ev.buttons) return;
    // The browser sends a move also when the page scrolls under a mouse that stands still.
    const at = `${ev.clientX} ${ev.clientY}`, moved = at !== last;
    last = at;
    const over = liveBlock(canvas, ev.target);
    if (!moved || !over || (handle && over.contains(handle))) return;
    if (host.locked()) { away(); return; }
    const ids = host.chosen(), many = ids.length > 1 && ids.includes(over.dataset.blockId ?? '');
    const node = many ? /** @type {HTMLElement} */ (canvas.querySelector('[data-block-id][data-selected]')) : over;
    if (handle && node.contains(handle)) return;
    const block = host.block(node.dataset.blockId ?? '');
    if (!block) return;
    handle ??= make();
    handle.setAttribute('aria-label', `Choose ${stepName(block, undefined, host.fields())}`);
    paint(false);
    place(node, handle);
    node.append(handle);
  });
  for (const type of ['keydown', 'input']) canvas.addEventListener(type, away, true);
  canvas.addEventListener('pointerleave', away);
}
