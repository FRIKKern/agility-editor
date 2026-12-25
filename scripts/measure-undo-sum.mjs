// For a measurement, never merged. All shares of measure-undo.mjs together. Nothing here needs a browser.
import { judge, SHARES } from './measure-undo-read.mjs';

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
      found.set([row.share, row.arm].join(), row);
    }
  }
  return [...found.values()];
}

/** The verdict first, then a line for each arm. @param {any[]} rows */
export function summary(rows) {
  const { verdict, table } = judge(rows), shares = new Set(rows.map(({ share }) => share)).size;
  return [verdict, ...table, `Read: ${shares} of ${SHARES} shares.`].join('\n');
}
