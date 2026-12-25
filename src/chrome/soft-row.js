// The calm row at the top of Agility's own page. Undo and Redo stand first, right after the name, and on a phone at the
// row's very edge: they are always there, always in the same place, and only go on and off. On a phone the row is one
// row and not two, so nothing has to go away while a text is written, and nothing comes back. And while the page
// scrolls nothing in it is measured or written.
import { UNSEEN } from './calm-bar.js';

const SVG = 'http://www.w3.org/2000/svg';
/** An arrow that turns back. Redo is the same one, mirrored. */
const TURNS = 'M7.6 4.2 3.8 8l3.8 3.8M4.2 8h7.6a4.1 4.1 0 0 1 0 8.2H8.4';

/** Undo and Redo as two arrows. Each keeps its name, for who hears it and for the tooltip.
 * @param {HTMLElement | null} steps the toolbar */
export function drawArrows(steps) {
  for (const slot of /** @type {NodeListOf<HTMLElement>} */ (steps?.querySelectorAll('[data-slot=button]') ?? [])) {
    const doc = slot.ownerDocument, name = slot.textContent ?? '';
    const svg = doc.createElementNS(SVG, 'svg'), path = doc.createElementNS(SVG, 'path');
    const look = { width: '20', height: '20', viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const [key, value] of Object.entries(look)) svg.setAttribute(key, value);
    if (name === 'Redo') path.setAttribute('transform', 'matrix(-1 0 0 1 20 0)');
    path.setAttribute('d', TURNS);
    svg.append(path);
    const said = doc.createElement('span');
    said.textContent = name;
    said.style.cssText = UNSEEN;
    slot.replaceChildren(svg, said);
  }
}

/** Runs `fit` on a scroll only when that can change something: the page leaves its top or comes back to it, or `now`
 * says so. @param {Window} win @param {() => void} fit @param {() => boolean} now @returns {() => void} */
export function onceScrolled(win, fit, now) {
  /** @type {boolean | undefined} */ let was;
  return () => {
    const down = win.scrollY > 0;
    if (down === was && !now()) return;
    was = down;
    fit();
  };
}
