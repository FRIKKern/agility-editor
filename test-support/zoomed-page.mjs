// A phone's window of 390 × 844 px that the author has zoomed in on, with the place for what the bar says. The boxes
// and the browser's top layer are made up here.
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { putSaid, saidPlace, sayIn, stopSaid } from '../src/chrome/said-place.js';

export const box = (top, height, left = 0, width = 390) => ({ top, height, left, width, bottom: top + height,
  right: left + width });
/** Longer than what is seen must rest, in ms. */
export const REST = 420;

/** The place is `at` px down, in a bar whose first buttons have the box `it.bar`, and View, in a wrapper with no box
 * of its own (viewport-mount.js), `it.view`. Its words are `words` px wide, and 40 px high in one line. */
export function page(t, at, words = 160) {
  const { window: win } = new JSDOM('<bp-agility><div data-slot=agility-bar><div data-slot=toolbar></div>'
    + '<div style="display: contents"><button>View</button></div></div>'
    + '<textarea style="font-size: 16px"></textarea></bp-agility>', { pretendToBeVisual: true });
  const doc = win.document, editor = doc.querySelector('bp-agility'), text = doc.querySelector('textarea');
  const eye = Object.assign(new win.EventTarget(), { offsetTop: 0, offsetLeft: 0, height: 844, width: 390, scale: 1 });
  const it = { at, words, left: 0, from: 0, high: 0, caret: 2000, looks: 0, puts: [], bar: null, view: null },
    layer = new Set();
  Object.defineProperty(win, 'visualViewport', { value: eye });
  win.ResizeObserver = class { observe() {} disconnect() {} };
  win.IntersectionObserver = class {
    constructor(run) { this.run = run; }
    observe(node) {
      it.looks += 1;
      this.on = true;
      setTimeout(() => {
        if (!this.on) return;
        // The browser's own answer is about the whole window, not the part that is zoomed in on.
        const place = node.getBoundingClientRect(), top = Math.max(place.top, 0);
        const high = Math.max(0, Math.min(place.bottom, 844) - top);
        this.run([{ boundingClientRect: place, intersectionRect: high ? box(top, high) : box(0, 0, 0, 0) }]);
      });
    }
    disconnect() { this.on = false; }
  };
  Object.assign(win.HTMLElement.prototype, {
    showPopover() { layer.add(this); it.puts.push('up'); }, hidePopover() { layer.delete(this); it.puts.push('down'); },
  });
  win.Element.prototype.getBoundingClientRect = function () {
    if (this.dataset?.slot === 'agility-said') return box(it.at, 40, it.left);
    if (this.dataset?.slot === 'toolbar' && it.bar) return it.bar;
    if (this.localName === 'button' && it.view) return it.view;
    if (this === note) return box(it.at, 40, it.left + it.from, it.words);
    if (this.dataset?.slot === 'agility-said-line') {
      if (this.style.width !== 'fit-content') return box(it.at, 40, it.left);
      const wide = Math.min(it.words, parseFloat(this.style.maxWidth) || 390);
      const high = it.high && Math.min(it.high, parseFloat(this.style.maxHeight) || it.high);
      return box(it.at, high || 40 * Math.ceil(it.words / wide), 0, wide);
    }
    return this === text ? box(it.caret, 30) : box(0, 0, 0, 0);
  };
  doc.elementsFromPoint = () => [doc.body];
  const note = doc.createElement('p'), line = saidPlace(editor);
  line.style.fontSize = '14px';
  putSaid(editor, [note], 'answer');
  t.after(() => stopSaid(editor));
  const edges = () => line.style.inset.split(' ').filter((one) => one !== 'auto').map(parseFloat);
  return { win, doc, it, eye, line, text, up: () => layer.has(line), edges,
    say: async (words) => { sayIn(note, words); await pause(60); },
    /** What a phone shows at `scale`, from `left` and `top` on. */
    look(scale, left = 0, top = 0, high = 844) {
      const turned = scale !== eye.scale;
      Object.assign(eye, { scale, offsetLeft: left, offsetTop: top, width: 390 / scale, height: high / scale });
      eye.dispatchEvent(new win.Event(turned ? 'resize' : 'scroll'));
    } };
}
