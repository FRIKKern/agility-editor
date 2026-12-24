// For a measurement, never merged. All shares of measure-undo.mjs together. Nothing here needs a browser.
import { decide, judge, SHARES, WINDOWS } from './measure-undo-read.mjs';
import { judgeSee } from './measure-undo-see.mjs';

/** The rows in logs and in notices, each once, however often it was printed. @param {string[]} texts */
export function rowsIn(texts) {
  /** @type {Map<string, any>} */ const found = new Map();
  for (const text of texts) {
    let plain = text;
    if (text.trimStart().startsWith('[')) {
      plain = JSON.parse(text).map((/** @type {any} */ { message }) => message).join('\n');
    }
    for (const [, json] of plain.matchAll(/ROW (\{.*\})\s*$/gm)) {
      const row = JSON.parse(json.replaceAll('%25', '%'));
      found.set([row.share, row.window, row.how, row.arm].join(), row);
    }
  }
  return [...found.values()];
}

/** The verdicts first, then a line for each arm. @param {any[]} rows */
export function summary(rows) {
  const scroll = rows.filter((row) => row.window), see = rows.filter((row) => row.how);
  const told = Object.keys(WINDOWS).map((window) => judge(scroll, window));
  const ways = ['forced', 'wheel'].map((how) => see.filter((row) => row.how === how));
  const shares = new Set(scroll.map(({ share }) => share)).size;
  return [decide(told[0], told[1]), ...told.map(({ verdict }) => verdict), ...ways.map((some, i) =>
    (some.length ? judgeSee(some) : `p-see, ${['forced', 'wheel'][i]}: VOID, nothing was read`)),
  ...told.flatMap(({ table }) => table), `Read: ${shares} of ${SHARES} shares.`].join('\n');
}
