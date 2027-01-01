// The least drawing there can be, for a page without a browser: every letter is 10 px wide, a line 20 px high, and
// words break at spaces. Each block has a band of its own, 200 px high, with its words 170 px in. With it, a mouse.
// It says nothing of how a real browser draws: that is tried in Chrome, on GitHub.
const WIDE = 10, HIGH = 20, BAND = 200;
export const LEFT = 170;
const RIGHT_TO_LEFT = /[\u0590-\u06ff]/;

/** Where each line begins and ends, by letter. @param {string} words @param {number} most letters in a line */
export function linesOf(words, most) {
  if (!(most >= 1)) throw new Error(`A line holds a letter at least, not ${most}`);
  /** @type {[number, number][]} */ const lines = [];
  for (let from = 0; from < words.length;) {
    const hard = words.indexOf('\n', from), end = hard < 0 ? words.length : hard + 1;
    let to = end;
    if (end - from > most) {
      const space = words.lastIndexOf(' ', from + most);
      to = space > from ? space + 1 : from + most;
    }
    lines.push([from, to]);
    from = to;
  }
  return lines;
}

/** @param {any} win a jsdom window @param {any} canvas @param {{ most?: number }} [how] */
export function draw(win, canvas, { most = 40 } = {}) {
  const { document } = win, was = win.getComputedStyle.bind(win);
  const bandOf = (/** @type {Element} */ at) => {
    const block = at.closest('[data-block-id]');
    return block ? [...canvas.querySelectorAll('[data-block-id]')].indexOf(block) * BAND : 0;
  };
  const box = (/** @type {number} */ left, /** @type {number} */ top, /** @type {number} */ width,
    /** @type {number} */ height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  win.Range.prototype.getClientRects = function rects() {
    const text = this.startContainer, { startOffset: a0, endOffset: b0 } = this;
    // Words with marks stand in several texts, one after the other on the same lines.
    let host = text.parentElement, before = 0;
    while (/^(a|em|strong)$/.test(host.localName)) host = host.parentElement;
    const parts = document.createTreeWalker(host, 4), words = host.textContent;
    for (let at = parts.nextNode(); at && at !== text; at = parts.nextNode()) before += at.data.length;
    const a = a0 + before, b = b0 + before;
    const top = bandOf(text.parentElement), rtl = RIGHT_TO_LEFT.test(words);
    return linesOf(words, most).flatMap(([from, to], n) => {
      // The space a line breaks at isn't drawn.
      const seen = to < words.length && /\s/.test(words[to - 1]) ? to - 1 : to, start = Math.max(a, from);
      const end = Math.min(b, seen);
      if (end <= start) return [];
      const left = rtl ? LEFT + (most - (end - from)) * WIDE : LEFT + (start - from) * WIDE;
      return [box(left, top + n * HIGH, (end - start) * WIDE, HIGH)];
    });
  };
  win.Element.prototype.getBoundingClientRect = function rect() {
    if (this === canvas) return box(0, 0, 720, BAND * 10);
    if (this.matches('[data-block-id]')) return box(0, bandOf(this), 720, BAND);
    return this.closest('[data-block-id]') ? box(LEFT, bandOf(this), most * WIDE, HIGH) : box(0, 0, 0, 0);
  };
  win.getComputedStyle = (/** @type {Element} */ at) => at === canvas ? { gridTemplateColumns:
    '30px '.repeat(Number(canvas.dataset.cols) || 24), gridTemplateRows: '20px '.repeat(20) }
    : Object.assign(Object.create(was(at)), { direction: RIGHT_TO_LEFT.test(at.textContent ?? '') ? 'rtl' : 'ltr' });
  /** @type {number | undefined} */ let held;
  Object.assign(canvas, { setPointerCapture: (/** @type {number} */ n) => { held = n; },
    hasPointerCapture: (/** @type {number} */ n) => held === n, releasePointerCapture: () => { held = undefined; } });
  // Without a grid of its own the pointer has nothing to be dragged over.
  document.elementFromPoint = (/** @type {number} */ x, /** @type {number} */ y) =>
    canvas.querySelectorAll('[data-block-id]')[Math.floor(y / BAND)]?.firstElementChild ?? null;
}

/** The place of letter `n` in block `id`, just inside it. @param {any} canvas @param {string} id @param {number} n */
export function placeOf(canvas, id, n, line = 0) {
  const band = [...canvas.querySelectorAll('[data-block-id]')].findIndex((at) => at.dataset.blockId === id);
  return { x: LEFT + n * WIDE + 2, y: band * BAND + line * HIGH + 5 };
}

/** @typedef {{ x: number, y: number }} Place */
/** A mouse, as a browser tells of one: the focus goes to what is pressed unless the page says no, the button comes up,
 * and the click follows in the same turn. @param {any} win @param {() => Promise<unknown>} quiet */
export function mouse(win, quiet, pointerType = 'mouse') {
  const { document } = win;
  /** @param {any} at @param {string} type @param {Place} place @param {object} [more] */
  const send = (at, type, { x, y }, more = {}) => {
    const { shiftKey = false, button = 0, ...own } = /** @type {any} */ (more);
    const event = new win.MouseEvent(type, { bubbles: true, cancelable: true, button, clientX: x, clientY: y,
      shiftKey, detail: type === 'click' ? 1 : 0, buttons: own.buttons ?? 0,
      altKey: !!own.altKey });
    return at.dispatchEvent(Object.assign(event, { isPrimary: true, pointerId: 1, pointerType }));
  };
  const over = async (/** @type {any} */ at, /** @type {Place} */ place) => {
    send(at, 'pointerover', place);
    send(at, 'pointermove', place);
    await quiet();
  };
  /** A press in an open text puts the caret there. @param {any} box @param {Place} place */
  const caret = (box, { x, y }) => {
    const { left, top, width } = box.getBoundingClientRect();
    if (!width || !box.value) return; // Nothing is drawn, or there is only one place.
    const lines = linesOf(box.value, width / WIDE);
    // After the last break there is a line without letters, as in a browser.
    if (box.value.endsWith('\n')) lines.push([box.value.length, box.value.length]);
    const [from, to] = lines[Math.max(0, Math.min(lines.length - 1, Math.floor((y - top) / HIGH)))];
    const seen = to - Number(to < box.value.length || box.value[to - 1] === '\n');
    const n = Math.max(from, Math.min(seen, from + Math.round((x - left) / WIDE)));
    box.setSelectionRange(n, n);
  };
  const down = async (/** @type {any} */ at, /** @type {Place} */ place, more = {}) => {
    if (send(at, 'pointerdown', place, more) && at.isConnected) {
      const on = at.closest('[tabindex], button:not([disabled]), textarea, [data-slot=agility-text]');
      on?.focus();
      if (on?.matches('[data-slot=agility-text]')) caret(on, place);
    }
    await quiet();
  };
  /** @param {any} at what the click lands on: with the pointer held, the canvas itself */
  const up = async (at, /** @type {Place} */ place, more = {}) => {
    send(at, 'pointerup', place, more);
    send(at, 'click', place, more);
    await quiet();
  };
  return { send, over, down, up,
    async click(/** @type {any} */ at, /** @type {Place} */ place = { x: 0, y: 0 }, more = {}) {
      await down(at, place, more);
      await up(at.isConnected ? at : document.querySelector('[data-slot=agility-canvas]'), place, more);
    } };
}
