// For a measurement, never merged. What the rounds of measure-hold-still.mjs say, and the limits, set before it ran.
import { CHANGED } from './measure-hold-still-reset.mjs';

/** Five letters that stand nowhere on the page side by side. */
export const WORD = 'Zqxjk';
/** @typedef {{ what: string, pace: string, form: string, arm: string }} Set */
/** Without and with stand side by side. @type {Set[]} */
export const SETS = ['ordinary', 'slow'].flatMap((pace) => [['label', 'grown'], ['label', 'capped'], ['href', 'grown'],
  ['double', 'grown'], ['Apply', 'grown']].flatMap(([what, form]) =>
  ['without', 'with'].map((arm) => ({ what, pace, form, arm }))));
/** `rounds` of each set, over all `shares`, and so many must be `usable`. The rest is of both paces together, some 60
 * rounds. `fault`: at least so many must show it without the mend, lost for a field and moved under the press for
 * Apply, or that kind is not shown. `lost`: at most with the mend, Apply's click too. `still`: at most in a form that
 * never grew, in either version. In the wrong place, and Apply moved with the mend: none. */
export const LIMITS = { shares: 5, rounds: 30, usable: 24, fault: 15, lost: 4, still: 2 };
/** Whether all five letters went into the words that stood there, side by side, and the rest is as it was. A
 * double-click marks one word, which the letters then replace. @param {any} told @param {boolean} word */
export function kept({ was, now }, word) {
  const at = now.indexOf(WORD);
  if (at < 0) return false;
  const before = now.slice(0, at), after = now.slice(at + WORD.length);
  if (!was.startsWith(before) || !was.slice(before.length).endsWith(after)) return false;
  const gone = was.slice(before.length, was.length - after.length);
  return gone === '' || (word && /^[^\s]+\s?$/.test(gone));
}

/** One round. @param {any} row */
export function read(row) {
  if (row.failed) return { usable: false, why: row.failed };
  const { what, form, marks, start, aimed, told } = row;
  const of = (/** @type {string} */ type) => marks.filter((/** @type {any} */ mark) => mark.type === type);
  const [down] = of('pointerdown'), [up] = of('pointerup'), [click] = of('click');
  if (!down || !up) return { usable: false, why: 'no press reached the page' };
  if (start.grown !== (form === 'grown')) return { usable: false, why: `the form was not ${form}` };
  if (!(start.y - down.y >= 30)) return { usable: false, why: 'the page had not glided 30 px' };
  if (!aimed.seen) return { usable: false, why: `${what} was not in sight when it was aimed at` };
  const one = what === 'double' ? 'label' : what, moved = Math.round((up.tops[one] - down.tops[one]) * 10) / 10;
  if (what === 'Apply') {
    if (down.on !== 'Apply') return { usable: false, why: `Apply was not under the press: ${down.what}` };
    return { usable: true, moved, lost: click?.on !== 'Apply' || told.applied !== CHANGED, wrong: false, met: '' };
  }
  const right = told.focused && kept(told, what === 'double');
  // Letters that stand in another box, or in the page.
  const wrong = told.others.length > 0 || (!right && told.inPage);
  return { usable: true, moved, lost: !right, wrong,
    met: `${down.on === one ? 'its box' : down.name === one ? 'its name' : down.what}, click on `
      + `${click?.on === one ? 'its box' : click?.name === one ? 'its name' : click?.what ?? 'nothing'}` };
}

const nameOf = (/** @type {Set} */ { what, pace, form, arm }) => `${what}, ${pace} pace, ${form}, ${arm}`;
/** @param {any[]} rows @param {(set: any) => boolean} which */
function count(rows, which) {
  const reads = /** @type {any[]} */ (rows.filter(which).map(read)), good = reads.filter((one) => one.usable);
  return { reads, good, asked: reads.length, usable: good.length, lost: good.filter((one) => one.lost).length,
    wrong: good.filter((one) => one.wrong).length, moved: good.filter((one) => Math.abs(one.moved) >= 1).length };
}
/** @param {string[]} all */
const tally = (all) => {
  /** @type {Record<string, number>} */ const sum = {};
  for (const one of all.filter(Boolean)) sum[one] = (sum[one] ?? 0) + 1;
  return Object.entries(sum).map(([one, n]) => `${n} x ${one}`).join('; ');
};

/** @param {any[]} rows */
export const table = (rows) => SETS.flatMap((set) => {
  const { reads, good, ...n } = count(rows, (row) => nameOf(row) === nameOf(set));
  return [`${nameOf(set)}: ${n.usable} usable of ${n.asked}. Lost ${n.lost}, in the wrong place ${n.wrong}, `
    + `moved under the press ${n.moved}`,
  ...[['lost after', tally(good.filter((one) => one.lost).map((one) => one.met))],
    ['not usable', tally(reads.map((one) => one.why))]]
    .filter(([, words]) => words).map(([what, words]) => `    ${what}: ${words}`)];
}).join('\n');

/** What each kind is called, and what shows its fault. @type {[string, string, 'lost' | 'moved'][]} */
const KINDS = [['label', 'Label', 'lost'], ['href', 'Link URL', 'lost'], ['double', 'The double-click', 'lost'],
  ['Apply', 'Apply', 'moved']];

/** @param {any[]} rows @returns {string[]} */
export function judge(rows) {
  const both = (/** @type {string} */ what, /** @type {string} */ form, /** @type {string} */ arm) =>
    count(rows, (row) => row.what === what && row.form === form && row.arm === arm);
  const few = [], uneven = [];
  for (const name of SETS.map(nameOf)) {
    const own = rows.filter((row) => nameOf(row) === name);
    if (count(own, () => true).usable < LIMITS.usable) few.push(name);
    // A share that is missing, broke off, or was given twice.
    const different = new Set(own.map(({ part, round }) => `${part} ${round}`)).size;
    if (own.length !== LIMITS.rounds || different !== LIMITS.rounds) uneven.push(name);
  }
  const shares = [...new Set(rows.map((row) => row.part))].sort();
  const still = ['without', 'with'].map((arm) => both('label', 'capped', arm));
  const sound = !few.length && !uneven.length && shares.length === LIMITS.shares
    && still.every((one) => one.lost <= LIMITS.still);
  const kinds = KINDS.map(([what, name, fault]) => {
    const without = both(what, 'grown', 'without'), mend = both(what, 'grown', 'with');
    const wrong = count(rows, (row) => row.what === what && row.arm === 'with').wrong;
    const shown = without[fault] >= LIMITS.fault, moves = fault === 'moved';
    const bad = mend.lost > LIMITS.lost || wrong > 0 || (moves && mend.moved > 0);
    const says = bad ? 'does not work' : !sound ? 'not measured' : shown ? 'works' : 'not shown';
    return { name, says, line: `${name}: ${says}. Without the mend ${without[fault]} of ${without.usable} `
      + `${moves ? 'moved under the press' : 'lost'} (${LIMITS.fault} or more). With it `
      + `${moves ? `${mend.moved} of ${mend.usable} moved (0), and ` : ''}${mend.lost} of ${mend.usable} lost `
      + `(${LIMITS.lost} or fewer), ${wrong} in the wrong place (0)` };
  });
  const named = (/** @type {string} */ says) =>
    kinds.filter((one) => one.says === says).map(({ name }) => name).join(', ');
  const works = named('works'), hidden = named('not shown'), fails = named('does not work');
  return [
    `Shares: ${shares.join(', ') || 'none'} (${LIMITS.shares} different ones)`,
    `Sets without ${LIMITS.rounds} different rounds: ${uneven.join(' | ') || 'none'}`,
    `Sets with fewer than ${LIMITS.usable} usable rounds: ${few.join(' | ') || 'none'}`,
    `A form that never grew: ${still.map((one) => `${one.lost} of ${one.usable}`).join(' and ')} lost, without and `
      + `with the mend (${LIMITS.still} or fewer each)`,
    ...kinds.map(({ line }) => line),
    `VERDICT: ${fails ? `IT DOES NOT WORK: ${fails}` : !sound || !works ? 'NOT MEASURED'
      : hidden ? `IT WORKS ONLY FOR: ${works}. NOT SHOWN: ${hidden}` : 'IT WORKS'}`,
  ];
}
