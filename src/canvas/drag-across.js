// A trial, never merged: a drag that began in the open text and leaves it goes on over the drawn paragraphs of the
// same column. Off unless the page's address has `?drag-across`: then nothing is listened to, and all is as before.
// The browser marks letters in its own box only, and words on the canvas can't be marked by it. So once the pointer is
// nearest to another text, the editor owns the selection: the open text is drawn by a stand-in in its exact place, the
// box under it goes unseen (it keeps its words, the focus and the browser's own drag, which goes on if the pointer
// comes back), and one highlight (`::highlight(agility-across)` in index.html) marks the letters of them all.
import { letterAt, letterInBox } from './caret-at.js';
import { canvasBlocks } from './roving.js';
import { textHost } from './text-host.js';

const NAME = 'agility-across', TEXT = '[data-slot="agility-text"]:not([data-draft])';

/** `at`: the letter the button went down before. `copy`: the stand-in, while the editor owns the selection.
 * `left`: the pointer has been out of the box. `point`: where it was last, in the window.
 * @typedef {{ box: HTMLTextAreaElement, id: number, at?: number, copy?: HTMLElement, left?: boolean,
 *   point?: [number, number] }} Press */

/** The words of `box`, set as it sets them, drawn where it is. @param {HTMLTextAreaElement} box */
function standIn(box) {
  const copy = box.ownerDocument.createElement('span');
  copy.dir = box.dir;
  copy.setAttribute('aria-hidden', 'true');
  copy.textContent = box.value;
  copy.style.cssText = `${box.style.cssText};position:absolute;white-space:pre-wrap;overflow-wrap:break-word;`
    + `pointer-events:none;width:${box.offsetWidth}px`;
  box.before(copy);
  const from = box.getBoundingClientRect(), to = copy.getBoundingClientRect();
  copy.style.translate = `${from.left - to.left}px ${from.top - to.top}px`;
  return copy;
}

/** @param {HTMLElement} canvas */
export function dragAcross(canvas) {
  const win = /** @type {any} */ (canvas.ownerDocument.defaultView), marks = win?.CSS?.highlights;
  if (!marks || !new URLSearchParams(win.location.search).has('drag-across')) return;
  /** @type {Press | null} */ let press = null;
  /** What is heard while the button is down. */ let heard = new AbortController();
  /** What is heard while the editor owns the selection. */ let holds = new AbortController();

  /** The browser's own selection, in its box, is the one that is seen. */
  function giveBack() {
    marks.delete(NAME);
    if (!press?.copy) return;
    press.copy.remove();
    press.copy = undefined;
    press.box.style.opacity = '';
  }
  function end() {
    heard.abort();
    holds.abort();
    giveBack();
    press = null;
  }

  /** The texts that are drawn one under another where the open one is. @param {HTMLElement} own */
  function column(own) {
    const { left, right } = own.getBoundingClientRect(), middle = (left + right) / 2;
    return canvasBlocks(canvas).map((node) => node.contains(own) ? own : textHost(node)).filter((host) => {
      if (host === own) return true;
      const box = host?.textContent?.trim() && host.getBoundingClientRect();
      return box && box.height > 0 && box.left <= middle && box.right >= middle;
    });
  }

  /** @param {PointerEvent} ev */
  function move(ev) {
    if (!press || ev.pointerId !== press.id) return;
    const { box } = press, { clientX: x, clientY: y } = ev;
    // The button came up where the page didn't hear of it: the selection stands as it was.
    if (!ev.buttons) { up(ev); return; }
    // The first move comes before the browser marks anything: the caret is where the button went down.
    press.at ??= box.selectionStart;
    press.point = [x, y];
    follow();
  }

  /** Marks from the press to where the pointer is, also when it is the page that moved under it. */
  function follow() {
    if (!press?.point) return;
    const { box, point: [x, y] } = press;
    if (!box.isConnected) { end(); return; }
    const far = (/** @type {HTMLElement} */ host) => {
      const { top, bottom } = host.getBoundingClientRect();
      return Math.max(top - y, y - bottom, 0);
    };
    const own = press.copy ?? box, texts = column(own);
    const to = texts.reduce((best, host) => far(host) < far(best) ? host : best, own);
    if (to === own) {
      giveBack();
      if (!press.left) return;
      // Chrome and Safari end their own drag once the pointer was held, so the letters in the box are marked here.
      holds.abort();
      const back = letterInBox(box, x, y) ?? press.at;
      const way = back < press.at ? 'backward' : 'forward';
      box.setSelectionRange(Math.min(press.at, back), Math.max(press.at, back), way);
      return;
    }
    if (!press.copy) {
      texts[texts.indexOf(box)] = press.copy = standIn(box);
      press.left = true;
      hold();
      box.style.opacity = '0';
      // The pointer is the text's until the button is up, also outside the window.
      try { box.setPointerCapture(press.id); } catch { /* the browser's own drag has it */ }
    }
    const { copy, at } = press, from = texts.indexOf(copy), till = texts.indexOf(to), down = till > from;
    const letter = letterAt(to, x, y);
    const ranges = texts.slice(Math.min(from, till), Math.max(from, till) + 1).map((host) => {
      const range = canvas.ownerDocument.createRange(), words = host.firstChild ?? host;
      range.selectNodeContents(host);
      // Of a text with formatted words, or a list, all is taken: letterAt() tells of plain words only.
      const place = host === copy ? at : host === to ? letter : undefined;
      if (place !== undefined) (host === copy) === down ? range.setStart(words, place) : range.setEnd(words, place);
      return range;
    });
    marks.set(NAME, new win.Highlight(...ranges));
  }

  /** @param {PointerEvent} ev */
  function up(ev) {
    if (!press || ev.pointerId !== press.id) return;
    heard.abort();
    if (!press.copy) { press = null; return; }
    rest();
  }

  /** The selection stands. The box has only a caret under it, so nothing can take its letters away unseen. */
  function rest() {
    if (press?.at !== undefined) press.box.setSelectionRange(press.at, press.at);
  }

  /** From when the editor owns the selection, not from when the button is up: a button let go outside a frame may never
   * be heard, and no key may reach the letters under a selection. */
  function hold() {
    if (!press) return;
    const { box } = press, hear = { signal: (holds = new AbortController()).signal, capture: true };
    win.addEventListener('pointerdown', end, hear);
    box.addEventListener('blur', () => { if (canvas.ownerDocument.hasFocus()) end(); }, hear);
    win.addEventListener('keydown', (/** @type {KeyboardEvent} */ key) => {
      if (/^(Meta|Control|Shift|Alt)$/.test(key.key)) return;
      rest();
      if (key.key === 'Tab' || key.metaKey || key.ctrlKey) { end(); return; }
      // No key does anything to it in this trial. Escape gives the caret back, where the button went down.
      key.preventDefault();
      key.stopImmediatePropagation();
      if (key.key === 'Escape') end();
    }, hear);
    // Words that come without a key: pasted from a menu, or spoken.
    box.addEventListener('beforeinput', (ev) => ev.preventDefault(), hear);
  }

  canvas.addEventListener('pointerdown', (ev) => {
    const box = /** @type {Element} */ (ev.target);
    if (!box.matches(TEXT) || ev.pointerType !== 'mouse' || !ev.isPrimary || ev.button) return;
    if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    end();
    press = { box: /** @type {HTMLTextAreaElement} */ (box), id: ev.pointerId };
    const hear = { signal: (heard = new AbortController()).signal, capture: true };
    win.addEventListener('pointermove', move, hear);
    win.addEventListener('scroll', follow, hear);
    win.addEventListener('pointerup', up, hear);
    win.addEventListener('pointercancel', end, hear);
    // A double click marks whole words, and its drag is the browser's own.
    box.addEventListener('mousedown', (/** @type {MouseEvent} */ { detail }) => { if (detail > 1) end(); }, hear);
  });
}
