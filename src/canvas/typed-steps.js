// What is typed in a textarea, noted for the box it may become (formats.js). Its own Undo is the browser's still.
import { wordsOf } from './written-steps.js';

/** @param {HTMLTextAreaElement} box @param {import('./written-steps.js').Steps} steps */
export function noteTyped(box, steps) {
  const was = () => {
    if (wordsOf(steps.now.runs) === box.value) steps.before(box.selectionStart, box.selectionEnd);
  };
  for (const type of ['beforeinput', 'keydown', 'pointerup', 'select', 'cut', 'paste']) box.addEventListener(type, was);
  box.addEventListener('input', (ev) => {
    const { inputType: type = '', data = null } = /** @type {InputEvent} */ (ev);
    const { value, selectionStart: from, selectionEnd: to } = box, { now } = steps;
    const side = type === 'historyUndo' ? 'undo' : type === 'historyRedo' ? 'redo' : '';
    if (value === wordsOf(now.runs) || (side && steps.found(value, side))) return;
    const kind = type === 'insertText' && data !== '\n' ? 'type' : /^deleteContent/.test(type) ? type : '';
    steps.note({ runs: [{ text: value }], from, to }, kind, now.from === now.to ? now.from : -1);
  });
}
