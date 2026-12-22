// While the page saves, a text box that Enter or Escape has ended waits, and no other block can open. What the author
// goes on typing is kept here and typed for them, key by key, when the save is done, so fast typing loses nothing.
import { deepActiveElement } from '../canvas/grid.js';
import { keepKey, spelled, typeInto } from '../canvas/typed-keys.js';
import { keyNote, sayKey } from './key-note.js';

const BOX = '[data-slot="agility-text"]';
const FIELD = `input, textarea, ${BOX}`;
const MOVES = ['Escape', 'F2', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const WAITING = 'Saving. What you type goes in when that is done.';
/** A quicker save than this says nothing about it. */
const QUIET_MS = 300;

/** @param {HTMLElement} canvas @param {ReturnType<typeof import('./controller.js').createController>} ctrl */
export function keyQueue(canvas, ctrl) {
  /** @type {string[]} */ let keys = [];
  let holding = false, sent = false;
  /** @type {Element | null} the box that waits */ let from = null;
  /** @type {MutationObserver | undefined} */ let lock;
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let slow;
  // A host that locks the editor right after an edit is saving it. Any other lock is there to stay.
  const saving = () => ctrl.isReadOnly() ? sent : (sent = false);
  const at = (/** @type {string} */ selector) => {
    const field = /** @type {HTMLTextAreaElement | null} */ (deepActiveElement(canvas));
    return field?.closest?.(selector) && !field.readOnly ? field : null;
  };

  function release() {
    lock?.disconnect();
    clearTimeout(slow);
    slow = undefined;
    holding = false;
  }

  /** Keeps keys from now until the save is done, `first` before any others. False when it cannot. */
  function hold(first = '') {
    const editor = canvas.parentElement, Observer = canvas.ownerDocument.defaultView?.MutationObserver;
    if (!editor || !Observer) return false;
    if (first) keys.unshift(first);
    holding = true;
    // After the box that waited has saved its words and opened the next one.
    lock = new Observer(() => { lock?.disconnect(); setTimeout(drain); });
    lock.observe(editor, { attributes: true, attributeFilter: ['readonly'] });
    slow = setTimeout(() => { if (keys.length) sayKey(canvas, WAITING); }, QUIET_MS);
    return true;
  }

  /** Types `text`, then goes on in a moment: the shared editor reads what was typed after the browser has drawn it in,
   * and a key that follows at once would find the box as it was. */
  function put(/** @type {HTMLElement} */ field, /** @type {string} */ text, /** @type {string} */ selector) {
    typeInto(field, text);
    holding = true;
    setTimeout(() => drain(selector));
  }

  function drain(selector = BOX) {
    release();
    const Key = canvas.ownerDocument.defaultView?.KeyboardEvent ?? KeyboardEvent;
    const first = at(selector);
    // The save failed, so its box is still open: the words go on after a space, where the caret was.
    if (first && first === from && keys.length) typeInto(first, ' ');
    from = null;
    while (keys.length && !holding) {
      const field = at(selector), active = deepActiveElement(canvas);
      if (!field && !canvas.contains(active)) {
        const words = spelled(keys);
        keys = [];
        if (words) sayKey(canvas, `“${words}” was not typed. Press Enter on a block to write in it.`);
        break;
      }
      let text = '';
      while (field && [...keys[0] ?? ''].length === 1) text += keys.shift();
      if (text) { put(field, text, selector); return; }
      const key = keys.shift();
      const press = new Key('keydown', { key, bubbles: true, cancelable: true, composed: true });
      const free = (field ?? active).dispatchEvent(press);
      if (field) { if (free && key === 'Enter' && field.localName === 'textarea') put(field, '\n', selector); }
      // A letter that opened the block it was pressed on goes in there.
      else if (free && !holding && [...key].length === 1 && at(selector)) put(at(selector), key, selector);
    }
    if (!holding && keyNote(canvas) === WAITING) sayKey(canvas, '');
  }

  // Before the box's own listener, which stops a key it takes.
  canvas.addEventListener('keydown', (ev) => {
    if (holding) {
      if (keepKey(keys, ev, MOVES) && !slow) slow = setTimeout(() => sayKey(canvas, WAITING), QUIET_MS);
      return;
    }
    if (!saving() || ev.isComposing || ev.keyCode === 229 || !['Enter', 'Escape'].includes(ev.key)) return;
    const box = at(BOX);
    if (box) {
      if (!hold()) return;
      from = box;
      setTimeout(() => { if (!ev.defaultPrevented) { from = null; drain(); } });
    } else if (ev.key === 'Enter' && /** @type {HTMLElement} */ (ev.target).dataset?.blockId
      && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.repeat && hold('Enter')) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);

  return {
    hold, saving,
    sent() { sent = true; },
    /** Types `more` in the field that has focus now. @param {string[]} more */
    type(more) {
      keys.push(...more);
      if (!holding) drain(FIELD);
    },
  };
}
