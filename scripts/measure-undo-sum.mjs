// For a measurement, never merged. All shares of measure-undo.mjs together. Nothing here needs a browser.
import { ALL, as, JOBS, judgeEqual, shares } from './measure-undo-equal.mjs';
import { judge, LIMITS } from './measure-undo-read.mjs';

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

const WAYS = /** @type {const} */ ([['equal', 'EQUAL'], ['old', 'OLD WAY']]);
const WHAT = { merged: '#1123', next: '#1123 and #1125' };
const signed = (/** @type {number} */ n) => `${n < 0 ? '' : '+'}${n.toFixed(2)}`;

/** The four verdicts first, then what they stand on. @param {any[]} rows */
export function summary(rows) {
  const lines = [], tables = [];
  for (const arm of /** @type {const} */ (['merged', 'next'])) {
    const mine = as(rows, arm), equal = judgeEqual(mine), old = judge(mine.map((one) => one.old));
    const name = (/** @type {string} */ text) => (arm === 'next' ? text.replaceAll('the merged ', 'the next ') : text);
    lines.push(`WITH ${WHAT[arm]}`, `  EQUAL    ${name(equal.verdict)}`, `  OLD WAY  ${name(old.verdict)}`);
    if (equal.state !== old.state) lines.push('  The two readings differ. Tell both.');
  }
  for (const [way, title] of WAYS) {
    tables.push('', `${title}, each share by itself: median ms a frame, and how far over the two without #1123`);
    const next = shares(as(rows, 'next'), way);
    for (const [i, one] of shares(as(rows, 'merged'), way).entries()) {
      const [without, again] = [one.without, one.again].map((gap) => gap.toFixed(1));
      tables.push(`  share ${one.share}: without ${without}, again ${again}, ${one.apart} apart; merged ${
        signed(one.over)}, next ${signed(next[i].over)}, slow ${signed(one.slow)}${
        one.answers || way === 'old' ? '' : `. CAN'T ANSWER: the same code is over ${LIMITS.noise} ms apart`}`);
    }
    tables.push(`${title}, all shares, those that can't answer too`);
    for (const arm of ALL) {
      const all = rows.filter((one) => one.arm === arm).map((one) => one[way]);
      const sum = (/** @type {string} */ what) => all.reduce((n, one) => n + one[what], 0);
      const share = 100 * sum('long') / sum('frames');
      tables.push(`  ${arm.padEnd(8)} ${all.flatMap(({ gaps }) => gaps).length} rounds, ${sum('frames')} frames, ${
        sum('long')} over 50 ms: ${share.toFixed(2)} per cent${share > LIMITS.long ? `, over the ${LIMITS.long}` : ''}${
        way === 'equal' ? `; label ${all.map(({ label }) => label).join(' ')} px; ${sum('short')} too short` : ''}`);
    }
  }
  tables.push('', 'Where a round begins, scrollY, and how much the panel has grown, in px, for each share');
  for (const arm of ALL) {
    const all = rows.filter((one) => one.arm === arm);
    tables.push(`  ${arm.padEnd(8)} ${all.map(({ start, grown }) => `${start} ${grown}`).join(', ')}`);
  }
  const read = new Set(rows.map(({ share }) => share)).size;
  return [...lines, ...tables, '', `Read: ${read} of ${JOBS} shares.`].join('\n');
}
