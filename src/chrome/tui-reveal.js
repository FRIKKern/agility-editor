import { readBands } from '../ops/tui-bands.js';
import { INDENT } from '../ops/tui-rows.js';

/** Keep the pane in both scroll boxes. A task list can be much taller than either. Its top-level markers start
 * after the renderer's indent. Wrapped words and nested tasks have an extra indent.
 * @param {HTMLElement} pre @param {string} frame @param {number} cols @param {string} key
 * @param {string | null} previous @param {number} [item] */
export function revealPane(pre, frame, cols, key, previous, item) {
  const height = pre.clientHeight;
  if (!frame || !height) return null;
  const pane = readBands(frame, cols, () => {})?.find(band => band.heavy);
  if (!pane) return null;
  let count = 0;
  const row = item >= 0 ? pane.rows.findIndex(words => words.startsWith(INDENT)
    && /^[☐☑](?: |$)/u.test(words.slice(INDENT.length)) && count++ === item) : -1;
  const at = row < 0 ? pane.top : pane.top + 1 + row;
  const end = row < 0 ? pane.bottom + 1 : at + 1;
  const current = JSON.stringify([key, cols, at, end]);
  if (current === previous) return current;
  const line = pre.scrollHeight / frame.split('\n').length;
  const whole = (pane.bottom + 1 - pane.top) * line <= height;
  const first = whole ? pane.top : at, last = whole ? pane.bottom + 1 : end;
  const top = Math.min(first * line, Math.max(pre.scrollTop, last * line - height));
  pre.dataset.focusBand = String(pane.top);
  if (top !== pre.scrollTop) pre.scrollTop = top;
  pre.dataset.focusLine = row < 0 ? '' : String(at);
  return current;
}
