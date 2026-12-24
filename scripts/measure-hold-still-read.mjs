// For a measurement, never merged. What the rounds of measure-hold-still.mjs say, and the limits, set before it ran.

/** Five letters that stand nowhere on the page side by side. */
export const WORD = 'Zqxjk';
/** @typedef {{ what: string, pace: string, form: string, arm: string }} Set */
/** Without and with stand side by side. @type {Set[]} */
export const SETS = ['ordinary', 'slow'].flatMap((pace) => [['label', 'grown'], ['label', 'capped'], ['href', 'grown'],
  ['double', 'grown'], ['Apply', 'grown']].flatMap(([what, form]) =>
  ['without', 'with'].map((arm) => ({ what, pace, form, arm }))));
/** `rounds` of each set, over all shares, and so many must be `usable`. Of both paces together, 60 rounds: `lost` at
 * most with the mend; `fault` at least without it, or nothing was measured; `still` at most in a form that never
 * grew. */
export const LIMITS = { rounds: 30, usable: 24, lost: 4, fault: 15, still: 2 };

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
    return { usable: true, moved, lost: click?.on !== 'Apply' || told.applied !== 'Changed', wrong: false, met: '' };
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

/** @param {any[]} rows @returns {string[]} */
export function judge(rows) {
  const both = (/** @type {string} */ what, /** @type {string} */ form, /** @type {string} */ arm) =>
    count(rows, (row) => row.what === what && row.form === form && row.arm === arm);
  const few = SETS.map(nameOf).filter((name) => count(rows, (row) => nameOf(row) === name).usable < LIMITS.usable);
  const wrong = count(rows, (row) => row.arm === 'with').wrong, fault = both('label', 'grown', 'without').lost;
  const still = ['without', 'with'].map((arm) => both('label', 'capped', arm).lost);
  const lost = ['label', 'href', 'double'].map((what) => both(what, 'grown', 'with').lost);
  const apply = both('Apply', 'grown', 'with');
  const measured = !few.length && fault >= LIMITS.fault && still.every((n) => n <= LIMITS.still);
  const works = wrong === 0 && lost.every((n) => n <= LIMITS.lost) && apply.moved === 0;
  return [
    `Sets with too few usable rounds: ${few.join(' | ') || 'none'}`,
    `The fault is there without the mend: ${fault} of 60 lost (${LIMITS.fault} or more)`,
    `A form that never grew: ${still.join(' and ')} of 60 lost (${LIMITS.still} or fewer)`,
    `With the mend, lost of 60: label ${lost[0]}, href ${lost[1]}, double ${lost[2]} (${LIMITS.lost} or fewer each)`,
    `With the mend, letters in the wrong place: ${wrong} (0)`,
    `With the mend, Apply moved under the press: ${apply.moved} (0); its click was lost: ${apply.lost}`,
    `VERDICT: ${!works ? 'IT DOES NOT WORK' : measured ? 'IT WORKS' : 'NOT MEASURED'}`,
  ];
}
