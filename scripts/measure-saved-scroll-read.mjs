// For a measurement, never merged. What the rounds of measure-saved-scroll.mjs say: which of them count, the table,
// and the verdict for each version.

/** Rounds that must count, in each order that the verdict stands on. */
export const WANT = 5;
export const ARMS = ['main', 'train'];
/** The orders, and how many rounds of each must count. */
export const ORDERS = { A: WANT, B: WANT, P: WANT, L: 1 };

const timeOf = (/** @type {any} */ row, /** @type {string} */ what) =>
  row.log?.findLast((/** @type {any} */ one) => one.what === what)?.ms;
const picture = (/** @type {any} */ row) =>
  row.log?.findLast((/** @type {any} */ one) => one.what.startsWith('picture '));

/** Why a round doesn't count, or ''. @param {any} row */
export function voidOf(row) {
  if (row.failed) return row.failed;
  const scroll = timeOf(row, 'scroll'), answer = timeOf(row, 'answer given'), shown = picture(row);
  if (!row.sent || !row.held) return `saves sent: ${row.sent}, answers held: ${row.held}`;
  if (scroll === undefined || answer === undefined || !row.newRev) return 'the save was never answered';
  const late = row.order === 'A' || row.order === 'L';
  if (late !== answer > scroll) return `the answer came ${late ? 'before' : 'after'} the scroll`;
  if (row.order === 'P' && !(row.waited > 0 && shown?.what === 'picture error' && shown.ms > scroll)) {
    return 'the picture did not fail after the scroll';
  }
  if (row.order === 'L' && shown?.what !== 'picture load') return 'the picture did not load';
  return '';
}

/** Whether a call that moved the page was the editor's own, as it heard that the page is saved. @param {any} move */
const bySave = ({ callers }) => callers.some((/** @type {string} */ one) => one.includes('chrome/standalone-panels.js'))
  && callers.some((/** @type {string} */ one) => one.includes('chrome/block-inspector-row.js'));
/** The calls that moved the page after the test's own scroll had been drawn, and before the press. @param {any} row */
const moves = (row) => row.log.filter((/** @type {any} */ one) =>
  one.what === 'moved' && one.ms > row.scrolled.ms && one.ms <= row.end.ms);

/** Before the answer the button could be pressed; after it nothing is there, and the save's own scroll moved the page.
 * @param {any} row */
const tookAway = (row) => row.settled.centre === 'button' && row.end.centre === 'nothing' && moves(row).some(bySave);
/** The button was reached and did its work. @param {any} row */
const reached = (row) => row.end.centre === 'button' && row.pressed === 'opened the form';

/** @param {any[]} rows @returns {string} */
export function table(rows) {
  const head = ['version', 'order', 'round', 'scrollY', 'p1 top', 'button top', 'window', 'centre', 'focus',
    'answer', 'picture', 'moved by', 'press'];
  const lines = rows.map((row) => {
    const lost = voidOf(row), who = [row.arm, row.order, String(row.round)];
    if (lost) return [...who, `VOID: ${lost}`];
    const scroll = timeOf(row, 'scroll'), after = (/** @type {number | undefined} */ ms) =>
      ms === undefined ? 'not seen' : `${ms > scroll ? '+' : ''}${Math.round(ms - scroll)} ms`;
    const steps = [row.scrolled, row.settled, row.end], shown = picture(row);
    const path = (/** @type {(one: any) => any} */ read) => steps.map(read).join(' > ');
    return [...who, `${Math.round(row.before.y)} > ${path(({ y }) => Math.round(y))}`, path(({ block }) => block?.top),
      path(({ button }) => button?.top), String(row.end.window), path(({ centre }) => centre), row.end.focus,
      after(timeOf(row, 'answer given')), shown ? `${shown.what.slice(8)} ${after(shown.ms)}` : 'not seen',
      moves(row).map((/** @type {any} */ one) => `${bySave(one) ? 'THE SAVE: ' : ''}${one.call} in `
        + `${one.callers[0] ?? 'the test'}`).join('; ') || 'no call',
      row.pressed.replace(/^the button did not hold still to be pressed in \d+ ms: it /, '')];
  });
  const all = [head, ...lines], full = all.filter(({ length }) => length === head.length);
  const wide = head.map((_, n) => Math.max(...full.map((line) => String(line[n]).length)));
  return all.map((line) => line.map((cell, n) => String(cell).padEnd(line.length < head.length && n > 2 ? 0 : wide[n]))
    .join(' | ').trimEnd()).join('\n');
}

/** Whether there is an answer for a version, and the answer. @param {any[]} rows @param {string} arm */
export function judge(rows, arm) {
  const of = (/** @type {string} */ order) =>
    rows.filter((row) => row.arm === arm && row.order === order && !voidOf(row));
  const a = of('A'), b = of('B'), p = of('P'), l = of('L');
  const gone = a.filter(tookAway).length, still = a.filter(reached).length, fine = b.filter(reached).length;
  const pic = p.filter(({ scrolled, settled }) => scrolled.centre === 'button' && settled.centre !== 'button').length;
  const lines = [
    `${arm}: A, the answer after the scroll: the save's own scroll took the button away in ${gone} of ${a.length}, `
      + `and it was reached in ${still}.`,
    `${arm}: B, the answer before the scroll: the button was reached in ${fine} of ${b.length}.`,
    `${arm}: P, saved, and only the picture fails after the scroll: the button was gone from under the pointer in `
      + `${pic} of ${p.length}${p.length < WANT ? ' (too few)' : ''}.`,
    `${arm}: L, as A with a picture that loads: taken away in ${l.filter(tookAway).length} of ${l.length}.`,
  ];
  const measured = a.length >= WANT && b.length >= WANT;
  const why = !measured ? `NOT MEASURED. Rounds that count: A ${a.length}, B ${b.length}, and ${WANT} are needed.`
    : gone === a.length && fine === b.length ? 'PROVEN. The answer to the save takes the button away, every time.'
      : still === a.length ? 'REFUTED. The answer to the save never takes the button away.'
        : 'NOT SETTLED. The rounds of one order do not agree, or something else moved the page: read the table.';
  return { measured, lines: [...lines, `VERDICT ${arm}: ${why}`] };
}
