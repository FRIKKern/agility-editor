import { readBands } from '../ops/tui-bands.js';
import { width } from '../ops/tui-cells.js';
import { INDENT } from '../ops/tui-rows.js';

/** Keep the pane in both scroll boxes. A task list can be much taller than either. Its top-level markers start
 * after the renderer's indent. Wrapped words and nested tasks have an extra indent.
 * @param {HTMLElement} pre @param {string} frame @param {number} cols @param {string} key
 * @param {string | null} previous @param {number} [item] */
export function revealPane(pre, frame, cols, key, previous, item) {
  const height = pre.clientHeight;
  pre.style?.removeProperty('--task-mark');
  pre.dataset.focusLine = '';
  if (!frame || !height) return null;
  const pane = readBands(frame, cols, () => {})?.find(band => band.heavy);
  if (!pane) return null;
  let count = 0;
  const row = item >= 0 ? pane.rows.findIndex(words => words.startsWith(INDENT)
    && /^[☐☑](?: |$)/u.test(words.slice(INDENT.length)) && count++ === item) : -1;
  const at = row < 0 ? pane.top : pane.top + 1 + row;
  // Redrawing earlier rows changes the address of the ink, never the reader's destination.
  const lines = frame.split('\n');
  if (row >= 0) {
    pre.dataset.focusLine = String(at);
    // A dot inside the unused indent scrolls with the text. Leave both the frame and its copy intact.
    const left = width(lines[pane.top].split('┏', 1)[0]) + 2;
    pre.style?.setProperty('--task-mark', 'radial-gradient(closest-side, currentColor 70%, transparent) '
      + `${left}ch calc(${at + 0.5}lh - 0.5ch) / 1ch 1ch no-repeat local`);
  }
  const current = JSON.stringify([key, cols]);
  if (current === previous) return current;
  const line = pre.scrollHeight / lines.length;
  const fits = (pane.bottom + 1 - pane.top) * line <= height;
  const first = fits || (at + 1 - pane.top) * line <= height ? pane.top : at;
  const last = fits ? pane.bottom + 1 : at + 1;
  const gap = row < 0 ? 0 : Math.min(line, Math.max(0, height - (last - first) * line));
  const top = !fits && first === pane.top ? first * line
    : Math.min(first * line, Math.max(pre.scrollTop, last * line + gap - height));
  if (top !== pre.scrollTop) pre.scrollTop = top;
  return current;
}
