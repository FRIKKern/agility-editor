// An article without a browser, where each block has a height of its own and what is in the hand follows it, so a test
// can compare what the author is shown with what is stored (test/held-turns.test.mjs).
import { setTimeout as sleep } from 'node:timers/promises';
import { mouse } from './drawn-page.mjs';
import { quiet, view } from './held-saves.mjs';

export { quiet, sleep, view };
const TOP = 100, WIDE = 480, COLUMN = 30, FRAME = 36;
const box = (/** @type {number} */ left, /** @type {number} */ top, /** @type {number} */ width,
  /** @type {number} */ height) => ({ left, top, width, height, right: left + width, bottom: top + height });

/** A title, and then two texts and a picture by turns. @param {number} count */
export function article(count) {
  const blocks = Array.from({ length: count }, (_, i) => ({ id: `b${i}`, ...i === 0
    ? { type: 'heading', level: 1, heading: 'Title' } : i % 3 === 2
      ? { type: 'figure', src: 'https://a.example/a.png', alt: 'A' } : { type: 'paragraph', text: `Words of ${i}` } }));
  const places = (/** @type {number} */ from, /** @type {number} */ to) => Object.fromEntries(blocks.map(({ id }, i) =>
    [id, { area: [i + 1, from, i + 2, to] }]));
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true, compactOrder: 'article',
    relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: {
      wide: { cols: 24, ref: true, places: places(5, 21) },
      compact: { cols: 8, pin: { by: 'owner', reason: 'x' }, places: places(1, 9) } } } };
}

/** @param {import('node:test').TestContext} t @param {number} count
 * @param {{ high?: number[], accept?: Function, head?: number, foot?: number, hang?: number, frame?: string,
 *   page?: object }} [how] `page`: another than that article, in `frame`. `high`: of each block, in px.
 * `head` and `foot`: of the bars that stand over the page, along the upper and the lower edge of the window.
 * `hang`: how much of `head` is a message that hangs under the bar, and stands in it */
export function open(t, count, { high = [], accept, head = 0, foot = 0, hang = 0, frame = 'wide',
  page = article(count) } = {}) {
  const { document } = view, main = document.createElement('main'), css = view.getComputedStyle;
  /** The blocks whose own paper is away for a while. @type {Set<string | undefined>} */ const clear = new Set();
  const { animate } = view.HTMLElement.prototype, { getBoundingClientRect } = view.Element.prototype;
  /** @type {{ id?: string, from: string }[]} */ const flights = [];
  view.HTMLElement.prototype.animate = /** @type {any} */ (function fly(/** @type {any[]} */ keys) {
    const id = this.closest('[data-block-id]')?.dataset.blockId;
    if (keys[0].transform) flights.push({ id, what: this.localName, from: keys[0].transform });
    if (keys.every((each) => each.backgroundColor === 'transparent')) clear.add(this.dataset.blockId);
    const flight = { onfinish: () => {}, cancel: () => {} };
    setTimeout(() => flight.onfinish());
    return flight;
  });
  const editor = /** @type {any} */ (document.createElement('bp-agility'));
  editor.setAttribute('frame', frame);
  if (accept) Object.assign(editor, { accept }).setAttribute('contract', '0.2');
  document.body.replaceChildren(main);
  const bars = ['header', 'aside'].map((name) => document.createElement(name));
  main.append(bars[0], editor, bars[1]);
  const message = document.createElement('p');
  bars[0].append(message);
  Object.assign(editor, { rev: '1', section: page });
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const highOf = (/** @type {string} */ id) => high[Number(id.slice(1))] ?? 80;
  let scrolled = 0;
  const bands = () => {
    let top = TOP - scrolled;
    return [...canvas.children].filter((node) => node.dataset.blockId).map(({ dataset: { blockId: id } }) => {
      top += highOf(id);
      return { id, top: top - highOf(id), high: highOf(id) };
    });
  };
  const band = (/** @type {string} */ id) => /** @type {{ top: number, high: number }} */ (bands()
    .find((each) => each.id === id));
  /** @type {number | undefined} */ let held;
  Object.assign(canvas, { setPointerCapture: (/** @type {number} */ n) => { held = n; },
    hasPointerCapture: (/** @type {number} */ n) => held === n, releasePointerCapture: () => { held = undefined; } });
  view.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ at, /** @type {any} */ part) => at !== canvas
    ? css.call(view, at, part) : { gridTemplateColumns: `${COLUMN}px `.repeat(Number(canvas.dataset.cols)),
      gridTemplateRows: bands().map((each) => `${each.high}px`).join(' ') || '80px' });
  view.Element.prototype.getBoundingClientRect = /** @type {any} */ (function rect() {
    const layer = this.closest('[data-held]'), own = this.closest('[data-block-id]');
    if (!this.isConnected) return box(0, 0, 0, 0);
    if (this === bars[0]) return box(0, 0, 24 * COLUMN, head - hang);
    if (this === message) return box(0, head - hang, 24 * COLUMN, hang);
    if (this === bars[1]) return box(0, view.innerHeight - foot, 24 * COLUMN, foot);
    if (this.dataset.above !== undefined) return box(0, -scrolled, 0, 0);
    if (this === canvas) return box(0, TOP - scrolled, 24 * COLUMN, bands().reduce((sum, each) => sum + each.high, 0));
    if (layer) {
      const at = own?.parentElement.style;
      const [dx, dy] = (/translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(layer.style.transform) ?? [0, 0, 0]).slice(1)
        .map(Number);
      return own ? box(parseFloat(at.left) + dx, parseFloat(at.top) + dy, WIDE, highOf(own.dataset.blockId))
        : box(dx, dy, 24 * COLUMN, 0);
    }
    if (this.dataset.slot === 'agility-ghost') {
      const [left, top, width, height] = ['left', 'top', 'width', 'height'].map((name) => parseFloat(this.style[name]));
      return box(left, top + TOP - scrolled, width, height);
    }
    if (!own || !canvas.contains(own)) return box(0, 0, 0, 0);
    const { top, high: tall } = band(own.dataset.blockId);
    return box((Number(own.dataset.area.split(',')[1]) - 1) * COLUMN, top, WIDE, tall);
  });
  const { elementFromPoint } = document, y = Object.getOwnPropertyDescriptor(view, 'scrollY');
  Object.defineProperty(view, 'scrollY', { configurable: true, get: () => scrolled });
  document.elementFromPoint = (/** @type {number} */ x, /** @type {number} */ y) => y < head - hang ? bars[0]
    : y < head ? message : y >= view.innerHeight - foot ? bars[1] : canvas;
  t.after(() => {
    view.getComputedStyle = css;
    document.elementFromPoint = elementFromPoint;
    if (y) Object.defineProperty(view, 'scrollY', y);
    Object.assign(view.HTMLElement.prototype, { animate });
    Object.assign(view.Element.prototype, { getBoundingClientRect });
    main.remove();
  });
  const hand = mouse(view, quiet), node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id="${id}"]`);
  /** Each line in the window, and the place it stands for. */
  const lines = () => [...editor.querySelectorAll('[data-landing]')].map(({ style, dataset, parentElement }) => {
    const at = parentElement.style;
    const px = (/** @type {string} */ value) => parseFloat(value) || 0, place = dataset.at.split(' ').slice(0, 2);
    const own = { fixed: style.position === 'fixed', place, upright: style.width === '3px' };
    if (style.position === 'fixed') return { ...own, top: px(style.top), bottom: px(style.top) + px(style.height) };
    // In the layer over what is held, or in the box on the canvas.
    if (style.height && style.top && style.width) {
      return { ...own, top: px(style.top) - scrolled, bottom: px(style.top) + px(style.height) - scrolled };
    }
    const top = px(at.top) + TOP - scrolled, tall = px(at.height), y = style.bottom && !style.top ? top + tall : top;
    return { ...own, top: own.upright ? top : y - 1.5, bottom: own.upright ? top + tall : y + 1.5 };
  });
  /** What the author sees: a line, and where; one that stands, and where; a frame; more of them; or nothing. */
  const shown = () => {
    const ghost = canvas.querySelector('[data-slot=agility-ghost]'), out = [];
    const above = editor.querySelector('[data-above] > [data-landing]'), line = ghost?.firstElementChild;
    if (above) {
      out.push(above.style.width === '3px' ? `side ${parseFloat(above.style.left) + 1.5}`
        : `line ${parseFloat(above.style.top) + 1.5}${above.style.position === 'fixed' ? ' at the edge' : ''}`);
    }
    if (ghost && ghost.style.visibility !== 'hidden') {
      const top = parseFloat(ghost.style.top) + TOP - scrolled;
      if (line?.style.width === '3px') out.push(`side ${parseFloat(ghost.style.left)}`);
      else if (line) out.push(`line ${line.style.top ? top : top + parseFloat(ghost.style.height)}`);
      if (!/^0/.test(ghost.style.border)) out.push(`frame ${ghost.style.left}`);
    }
    return out.join(' and ') || 'nothing';
  };
  return { editor, canvas, hand, node, band, bands, shown, lines, flights, clear,
    order: () => editor.section.blocks.map((/** @type {any} */ block) => block.id).join(),
    places: () => JSON.stringify(editor.section.layout.frames.wide.places),
    /** The page scrolls under a hand that is still. */
    async scroll(/** @type {number} */ by) {
      scrolled += by;
      view.dispatchEvent(new view.Event('scroll'));
      await sleep(FRAME);
    },
    held: () => Boolean(editor.querySelector('[data-held]')),
    take: async (/** @type {string} */ id, /** @type {number} */ x, /** @type {number} */ y) =>
      hand.down(node(id).firstElementChild, { x, y }),
    async move(/** @type {number} */ x, /** @type {number} */ y, more = {}) {
      hand.send(canvas, 'pointermove', { x, y }, { buttons: 1, ...more });
      await sleep(FRAME);
    },
    async letGo(/** @type {number} */ x, /** @type {number} */ y, more = {}) {
      await hand.up(canvas, { x, y }, more);
      await sleep(FRAME);
    } };
}
