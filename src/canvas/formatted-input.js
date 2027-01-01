// What keys, pastes, drops and the clipboard do in a text with marks (formatted-box.js). The browser says what it is
// about to do (`beforeinput`), and it is done in the runs instead. What it does without asking is taken over after.
import { paragraphMarkup, portableParagraph } from '../model/paragraph-runs.js';
import { boxText, endAt, putRuns, slice, startAt } from '../ops/paragraph-edit.js';
import { pastedRuns } from './pasted-runs.js';
import { wordsOf } from './written-steps.js';

/** @typedef {import('./formatted-box.js').Words} Words */
/** @typedef {import('../model/paragraph-runs.js').Run} Run */
const escape = (/** @type {string} */ text) =>
  text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`).replace(/\n/g, '<br>');

/** Half an emoji is no character. @param {string} text @param {number} at @param {number} step */
const whole = (text, at, step) =>
  /[\ud800-\udbff]/.test(text[at - 1] ?? '') && /[\udc00-\udfff]/.test(text[at] ?? '') ? at + step : at;

/** What is pasted or dropped, in place of what is selected. @param {Words} words
 * @param {Pick<DataTransfer, 'getData'> & { files?: FileList }} data
 * @param {Document} doc @param {number} start @param {number} end @param {string} type
 * @returns {boolean} whether there was anything for a text */
export function putPasted(words, data, doc, start, end, type = 'insertFromPaste') {
  const plain = data.getData('text/plain'), html = data.getData('text/html');
  // Words copied with a picture are words. A blank text beside one lets it through (../element/paste-words.js).
  if (data.files?.length && !plain.trim()) return false;
  const { DOMParser } = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const { runs } = pastedRuns(html, plain, DOMParser), text = wordsOf(runs);
  if (!text) return false;
  // Without markup it is as if it was written there. With it, what isn't bold there isn't bold here.
  words.enter(html ? runs : text, start, end, { type, data: text });
  return true;
}

/** @param {HTMLTextAreaElement} box @param {Words} words
 * @param {(kind: 'bold' | 'italic') => void} toggle */
export function formattedInput(box, words, toggle) {
  const doc = box.ownerDocument;
  /** Words on their way from one place in the text to another. @type {[number, number] | null} */ let moving = null;

  /** Where the browser is about to do it. @param {InputEvent} ev @returns {[number, number]} */
  function target(ev) {
    const [range] = ev.getTargetRanges?.() ?? [];
    if (range && box.contains(range.startContainer) && box.contains(range.endContainer)) {
      const text = words.value, [a, b] = [words.at(range.startContainer, range.startOffset),
        words.at(range.endContainer, range.endOffset)];
      return [whole(text, a, -1), whole(text, b, 1)];
    }
    const [from, to] = words.place();
    return [from, to];
  }

  /** @param {InputEvent} ev */
  function erase({ inputType: type, data }, /** @type {number} */ from, /** @type {number} */ to) {
    const text = words.value, ahead = /Forward$/.test(type), [a, b] = words.place();
    if (from === to && ahead && to < text.length) to = endAt(text, to + 1);
    else if (from === to && /Backward$/.test(type) && from) from = startAt(text, from - 1);
    if (from === to) return;
    words.enter('', from, to, { type, data, ...(a === b && { kind: ahead ? 'ahead' : 'back' }) });
  }

  /** @param {InputEvent} ev @param {number} at */
  function drop(ev, at) {
    const { dataTransfer } = ev;
    if (!moving) {
      if (dataTransfer) putPasted(words, dataTransfer, doc, at, at, ev.inputType);
      return;
    }
    const [a, b] = moving, taken = slice(words.runs, a, b), size = b - a;
    moving = null;
    if (at > a && at < b) return;
    const [from, to] = words.place(), rest = putRuns(words.runs, a, b, []), start = at > a ? at - size : at;
    words.steps.before(from, to);
    words.put(putRuns(rest, start, start, taken), start, start + size, { type: ev.inputType });
  }

  box.addEventListener('beforeinput', (ev) => {
    const { inputType: type, data } = ev;
    if (box.readOnly) { ev.preventDefault(); return; }
    if (ev.isComposing || words.composing || /Composition/.test(type)) return;
    words.settle();
    if (!ev.cancelable) return;
    const [from, to] = target(ev);
    ev.preventDefault();
    if (type === 'historyUndo' || type === 'historyRedo') words.step(type === 'historyUndo' ? 'undo' : 'redo');
    else if (type === 'formatBold' || type === 'formatItalic') toggle(type === 'formatBold' ? 'bold' : 'italic');
    else if (type === 'insertLineBreak' || type === 'insertParagraph') words.enter('\n', from, to, { type });
    else if (type === 'deleteByDrag') {
      const mine = moving = [from, to];
      // It can go to another text on the page. Then it only goes from here.
      setTimeout(() => { if (moving === mine) { moving = null; erase(ev, from, to); } });
    } else if (type === 'insertFromDrop') drop(ev, from);
    else if (type.startsWith('delete')) erase(ev, from, to);
    else if (type === 'insertFromPaste' && ev.dataTransfer) putPasted(words, ev.dataTransfer, doc, from, to, type);
    else if (type.startsWith('insert')) {
      const text = boxText(data ?? ev.dataTransfer?.getData('text/plain') ?? '');
      if (text) words.enter(text, from, to, { type, data, ...(type === 'insertText' && { kind: 'type' }) });
    }
  });
  // What is written here tells of itself. Anything else is the browser's own doing.
  box.addEventListener('input', () => { if (!words.composing) words.settle(); }, true);
  box.addEventListener('keydown', (ev) => {
    if (ev.isComposing || ev.keyCode === 229) return;
    words.settle();
    const key = ev.key.toLowerCase(), again = key === 'y' && ev.ctrlKey && !ev.shiftKey;
    if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || !(key === 'z' || again)) return;
    if (words.step(ev.shiftKey || again ? 'redo' : 'undo')) ev.preventDefault();
    // Until something is written in it, they are the page's (text-edit.js).
    else if (box.dataset.untouched === undefined) ev.preventDefault();
  });
  box.addEventListener('paste', (ev) => {
    const [from, to] = words.place();
    if (!ev.clipboardData || ev.defaultPrevented) return;
    if (box.readOnly || putPasted(words, ev.clipboardData, doc, from, to)) ev.preventDefault();
  });
  for (const type of /** @type {const} */ (['copy', 'cut'])) {
    box.addEventListener(type, (ev) => {
      const [from, to] = words.place(), runs = slice(words.runs, from, to);
      if (from === to || !ev.clipboardData) return;
      ev.preventDefault();
      ev.clipboardData.setData('text/plain', wordsOf(runs));
      ev.clipboardData.setData('text/html', paragraphMarkup(portableParagraph(runs), escape) ?? '');
      if (type === 'cut' && !box.readOnly) words.enter('', from, to, { type: 'deleteByCut' });
    });
  }
  // A link is words while it is written, also with Cmd or the middle button.
  for (const type of ['click', 'auxclick']) {
    box.addEventListener(type, (ev) => {
      if (/** @type {Element} */ (ev.target).closest?.('a')) ev.preventDefault();
    });
  }
}
