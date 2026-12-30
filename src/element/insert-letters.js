// The palette returns focus to its trigger until the host accepts. Only keys typed there belong to the insertion.
import { deepActiveElement, isTextInput } from '../canvas/grid.js';
import { toTell } from './clicks-left.js';
import { composingKey, keepKey, oneLetter, shortcut } from './kept-letters.js';
import { GONE, NOT_NOW, notWritten, WRITE_AGAIN } from './one-click-said.js';

/** The button can outlive its editor. @type {WeakMap<HTMLElement, () => void>} */
const pending = new WeakMap();
/** @param {HTMLElement} canvas */
export const syncAdd = canvas => pending.get(canvas)?.();

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl
 * @param {HTMLElement} trigger @param {Promise<string>} answer */
export function insertLetters(canvas, ctrl, trigger, answer) {
  const doc = canvas.ownerDocument, page = ctrl.history().page;
  /** @type {AbortController | undefined} */ let stop;
  const press = { letters: '', gone: false };
  let typed = false, left = false, composing = false, dead = false, missed = false;
  const here = () => ctrl.busy() && ctrl.history().page === page && !ctrl.isReadOnly()
    && deepActiveElement(canvas) === trigger;
  // A click away can leave focus on the trigger. A scroll or a window blur isn't a click.
  const leave = () => { if (typed && ctrl.busy()) left = true; };
  // Moving the editor can disconnect it. Keep its letters, but free the outside button while it is away.
  function sync() {
    if (!canvas.isConnected) { stop?.abort(); stop = undefined; return; }
    if (stop) return;
    stop = new doc.defaultView.AbortController();
    const { signal } = stop;
    doc.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'touch') leave(); }, { signal, capture: true });
    doc.addEventListener('click', leave, { signal, capture: true });
    doc.addEventListener('focusin', ev => {
      if (deepActiveElement(canvas) === trigger) left = false;
      else if (isTextInput(ev)) leave();
    }, { signal, capture: true });
    trigger.addEventListener('compositionstart', () => {
      if (!here() || left) return;
      composing = true;
      press.gone = false; // A preceding 229 belongs to this composition.
    }, { signal });
    trigger.addEventListener('compositionend', ev => {
      if (!composing) {
        if (left && here() && ev.data) missed = true;
        return;
      }
      composing = dead = false;
      if (ev.data) { press.letters += ev.data; typed = true; }
    }, { signal });
    trigger.addEventListener('keydown', ev => {
      if (!here() || ev.defaultPrevented || composing) return;
      if (left) {
        // Leave the key alone after a click away, but don't silently keep just the first letters.
        if (!shortcut(ev) && (oneLetter(ev.key) || composingKey(ev))) missed = true;
        return;
      }
      missed ||= press.gone;
      if (ev.key === 'Dead') { dead = true; return; }
      if (dead) {
        if (ev.key === 'Escape' || ev.key === 'Backspace') { dead = false; return; }
        if (!oneLetter(ev.key)) return;
        dead = false;
        // Some keyboards give only the base key. Never silently use it in place of an accented letter.
        if (/^[a-z]$/i.test(ev.key)) { missed = true; return; }
      }
      if (!typed && (ev.key === ' ' || ev.key === 'Backspace')) return;
      keepKey(canvas, ev, press);
      typed ||= !!press.letters;
    }, { signal });
  }
  pending.set(canvas, sync);
  sync();

  const tell = toTell(canvas);
  function finish() {
    if (pending.get(canvas) === sync) pending.delete(canvas);
    stop?.abort();
  }
  function lost(gone = false) {
    finish();
    if (press.letters) tell.add(notWritten(press.letters, gone ? GONE : NOT_NOW));
  }
  // A refusal or a page replacement can end the request without ever opening its text.
  answer.then(() => {
    if (!canvas.isConnected) { finish(); return; }
    if (!stop?.signal.aborted) lost(true);
    if (missed || press.gone || composing || dead) tell.add(WRITE_AGAIN);
    tell.done();
  });
  return {
    get removed() { return !canvas.isConnected; },
    get left() { return typed && (left || deepActiveElement(canvas) !== trigger); },
    lost,
    /** @param {boolean} here */
    take(here) {
      finish();
      if (!typed || ctrl.isReadOnly() || !canvas.isConnected) return;
      const text = press.letters;
      return { was: '', text, from: text.length, to: text.length, cuts: [], done: false, left: !here };
    },
  };
}
