// For a measurement, never merged. What the rounds of measure-field-miss.mjs say, and the limits, set before it ran.

/** @typedef {{ what: string, how: string, pace: string, form: string }} Set */
const PACES = ['ordinary', 'slow'];
/** @type {Set[]} */
export const SETS = PACES.flatMap((pace) => [
  ...['wheel', 'finger'].map((how) => ({ what: 'Apply', how, pace, form: 'grown' })),
  ...['chasing', 'waiting'].flatMap((how) => ['grown', 'capped'].map((form) => ({ what: 'field', how, pace, form }))),
]);
/** `rounds` of each set, over all shares. A set counts from `usable` of them. `mend`: so many rounds, or so many more
 * than the capped form has. `drop`: at most so many in every set. Between the two nothing is decided. */
export const LIMITS = { rounds: 30, usable: 24, mend: 3, drop: 0 };

/** One round. @param {any} row */
export function read(row) {
  if (row.failed) return { usable: false, why: row.failed };
  const { what, form, marks, start, scrolled, words } = row;
  const down = marks.find((/** @type {any} */ one) => one.type === 'pointerdown');
  if (!down) return { usable: false, why: 'no press reached the page' };
  if (start.grown !== (form === 'grown')) return { usable: false, why: `the form was not ${form}` };
  if (!(start.y - down.y >= 30)) return { usable: false, why: 'the page had not glided 30 px' };
  if (what === 'field') {
    const missed = !down.label;
    return { usable: true, missed, landed: missed ? `${down.where}: ${down.on}` : '', focus: words.focus,
      gone: missed && words.where === 'nowhere', silent: missed && words.where === 'nowhere' && !words.said,
      into: missed ? words.where : '' };
  }
  if (!down.apply) return { usable: false, why: 'Apply was not under the press' };
  const click = marks.find((/** @type {any} */ one) => one.type === 'click');
  const end = click ?? marks.find((/** @type {any} */ one) => one !== down && one.type !== 'pointerdown') ?? down;
  const resized = Math.abs(end.high - down.high) >= 1;
  // A tap that only stops a glide gets no click from the browser, wherever Apply is.
  return { usable: true, resized, moved: Math.round(end.applyTop - down.applyTop), missed: !click?.apply,
    ours: resized && !click?.apply, noClick: !click, glided: scrolled !== null && scrolled > down.ms };
}

/** @param {Set} set */
const nameOf = ({ what, how, pace, form }) => `${what}, ${how}, ${pace} pace, ${form}`;
/** @param {any[]} rows @param {Set} set */
function count(rows, set) {
  const reads = rows.filter((row) => nameOf(row) === nameOf(set)).map(read), good = reads.filter((one) => one.usable);
  const of = (/** @type {string} */ key) => good.filter((/** @type {any} */ one) => one[key]).length;
  return { reads, good, asked: reads.length, usable: good.length, missed: of('missed'), gone: of('gone'),
    silent: of('silent'), resized: of('resized'), ours: of('ours'), noClick: of('noClick'), glided: of('glided') };
}
/** @param {(string | undefined)[]} all */
const tally = (all) => Object.entries(all.filter(Boolean).reduce((/** @type {Record<string, number>} */ sum, one) =>
  ({ ...sum, [String(one)]: (sum[String(one)] ?? 0) + 1 }), {})).map(([one, n]) => `${n} x ${one}`).join('; ');

/** @param {any[]} rows */
export const table = (rows) => SETS.flatMap((set) => {
  const { reads, good, ...n } = count(rows, set);
  const line = set.what === 'field'
    ? `missed ${n.missed}, letters gone ${n.gone}, and nothing said ${n.silent}`
    : `form resized under the press ${n.resized}, and Apply missed ${n.ours}; missed in all ${n.missed}, `
      + `of them no click at all ${n.noClick}; the page scrolled on after the press ${n.glided}`;
  return [`${nameOf(set)}: ${n.usable} usable of ${n.asked}. ${line}`,
    ...[['landed on', tally(good.map((/** @type {any} */ one) => one.landed))],
      ['letters went to', tally(good.map((/** @type {any} */ one) => one.into))],
      ['focus after a miss', tally(good.map((/** @type {any} */ one) => one.missed ? one.focus : ''))],
      ['not usable', tally(reads.map((/** @type {any} */ one) => one.why))]]
      .filter(([, words]) => words).map(([what, words]) => `    ${what}: ${words}`)];
}).join('\n');

/** @param {any[]} rows @returns {string[]} what the limits say of each question */
export function judge(rows) {
  const { usable, mend, drop } = LIMITS;
  const all = SETS.map((set) => ({ set, ...count(rows, set) }));
  /** `beside`: it is a difference between two sets, so both must be measured before it says anything. */
  const say = (/** @type {string} */ what, /** @type {typeof all} */ sets, /** @type {number[]} */ found,
    beside = false) => {
    if (!beside && found.some((n) => n >= mend)) return `${what}: MEND`;
    const few = sets.filter((one) => one.usable < usable).map((one) => nameOf(one.set));
    if (few.length) return `${what}: NOT MEASURED, too few usable rounds in: ${few.join(' | ')}`;
    return `${what}: ${found.some((n) => n >= mend) ? 'MEND' : found.every((n) => n <= drop) ? 'DROP IT'
      : 'NOT DECIDED'}`;
  };
  const apply = all.filter(({ set }) => set.what === 'Apply'), field = all.filter(({ set }) => set.what === 'field');
  const grown = field.filter(({ set }) => set.form === 'grown');
  const capped = (/** @type {Set} */ { how, pace }) => field.find(({ set }) =>
    set.how === how && set.pace === pace && set.form === 'capped');
  return [
    say('1. The form resizes under a press on Apply', apply, apply.map((one) => one.ours)),
    say('2. Letters are gone after a missed field, and nothing is said', field, field.map((one) => one.silent)),
    say('3. The form that gives back its room makes authors miss', field,
      grown.map((one) => Math.max(0, one.missed - (capped(one.set)?.missed ?? 0))), true),
  ];
}
