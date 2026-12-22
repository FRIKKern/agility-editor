// Decides whether writing and pasting several paragraphs went as one text would. It is given only what an author sees
// on the page, what is saved, and what the page shows after a reload; it knows nothing of how the page did it.
// No browser here: scripts/one-text-judge.test.mjs hands every case the right result and wrong ones.
import { readFileSync } from 'node:fs';

/** @typedef {{ text: string, italic?: boolean, bold?: boolean, href?: string }} Run */
/** One paragraph to expect. Neighbouring cells may share one, and so may one that `joins` its neighbour.
 * @typedef {{ text?: string, runs?: Run[], cell?: boolean, joins?: 'next' | 'previous', kind?: string }} Unit */
/** One paragraph as read. @typedef {{ text: string, runs: Run[], kind?: string, box?: number[] }} Seen */
/** @typedef {{ name: string, from?: string, plain?: string, html?: string, units?: Unit[], signs?: string[],
 *   counts?: boolean, refusable?: boolean, long?: number }} Case */
/** @typedef {{ page: Seen[], saved: Seen[], again: Seen[], ran?: boolean, unsafe?: boolean, said?: string[] }} Found */

/** The typed letter that shows where the caret was. No case has it in its own words. */
export const MARK = 'X';
export const HEAD = 'Lamp notes', ABOVE = 'Above, a shelf holds paper.', BELOW = 'Below, a drawer holds string.';

/** Where each text is pasted: the paragraph's words, the caret, the letters selected from it, and what stays on both
 * sides. An empty paragraph is the one Enter opens below the paragraph above. */
export const PLACES = /** @type {const} */ ({
  empty: { words: '', from: 0, select: 0, before: '', after: '' },
  middle: { words: 'Before  after', from: 7, select: 0, before: 'Before ', after: ' after' },
  selection: { words: 'Keep these two words here', from: 5, select: 15, before: 'Keep ', after: ' here' },
});

/** The cases in a file, the long one written out. @param {string | URL} file @returns {Case[]} */
export function readCases(file = new URL('./one-text-cases.json', import.meta.url)) {
  return JSON.parse(readFileSync(file, 'utf8')).cases.map((/** @type {Case} */ each) => {
    if (!each.long) return each;
    const lines = Array.from({ length: each.long }, (_, i) => `Line ${i + 1} carries token-${i + 1}.`);
    return { ...each, plain: lines.join('\n\n'), units: lines.map((text) => ({ text })) };
  });
}

/** One paragraph's words: spaces beside each other are one, and none stand at a line's ends. @param {string} text */
export const tidy = (text) => text.replace(/[\u200b\ufeff]/g, '').split(/\r?\n/)
  .map((line) => line.replace(/[^\S\n]+/g, ' ').trim()).join('\n').replace(/^\n+|\n+$/g, '');
/** @param {Unit} unit @returns {Run[]} */
export const runsOf = (unit) => unit.runs ?? [{ text: unit.text ?? '' }];
/** @param {Unit} unit */
export const textOf = (unit) => tidy(runsOf(unit).map((run) => run.text).join(''));

/** The paragraphs around and in a paste. The words before it join its first paragraph and the words after it its last.
 * Where the text has cells they may also stand alone. @param {Case} each @param {keyof typeof PLACES} place
 * @returns {Unit[]} */
export function pasted(each, place) {
  const { before, after } = PLACES[place], units = [...each.units ?? []];
  if (before && units.some((unit) => unit.cell))
    return around([{ text: before, joins: 'next' }, ...units, { text: after, joins: 'previous' }]);
  if (before) {
    units[0] = { ...units[0], runs: [{ text: before }, ...runsOf(units[0])] };
    const last = units[units.length - 1];
    units[units.length - 1] = { ...last, runs: [...runsOf(last), { text: after }] };
  }
  return around(units);
}

/** @param {Unit[]} units @returns {Unit[]} */
export const around = (units) => [{ text: HEAD, kind: 'heading' }, { text: ABOVE }, ...units, { text: BELOW }];

const words = (/** @type {string[]} */ texts) => texts.flatMap((text) => text.split(/\s+/)).filter(Boolean);

/** How many expected words are gone, out of order, or there without being expected.
 * @param {string[]} want @param {string[]} got */
export function countWords(want, got) {
  /** @type {Map<string, number>} */ const left = new Map();
  for (const word of got) left.set(word, (left.get(word) ?? 0) + 1);
  let both = 0;
  for (const word of want) {
    const n = left.get(word) ?? 0;
    if (n) { both++; left.set(word, n - 1); }
  }
  // The longest list of words that is in the same order in both.
  let row = new Array(got.length + 1).fill(0);
  for (const word of want) {
    const next = [0];
    for (let j = 0; j < got.length; j++) next.push(word === got[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  return { lost: want.length - both, moved: both - row[got.length], extra: got.length - both };
}

/** Whether `got` holds each unit as its own paragraph; cells beside each other may share one.
 * @param {Unit[]} want @param {string[]} got */
export function sameSplit(want, got) {
  const may = (/** @type {number} */ i) => i + 1 < want.length && ((want[i].cell && want[i + 1].cell)
    || want[i].joins === 'next' || want[i + 1].joins === 'previous');
  let at = 0;
  for (const text of got) {
    if (at >= want.length) return false;
    // What shares a paragraph may be kept apart in it by a space, a tab or a line end.
    const whole = may(at) ? tidy(text.replace(/\n/g, ' ')) : text;
    let joined = textOf(want[at]);
    while (joined !== whole && may(at)) joined += ` ${textOf(want[++at])}`;
    if (joined !== whole) return false;
    at++;
  }
  return at === want.length;
}

/** Each letter's look, in order, spaces and the typed mark left out. @param {{ runs: Run[], kind?: string }[]} list */
const looks = (list) => list.filter((each) => each.kind !== 'heading' && each.kind !== 'picture')
  .flatMap((each) => each.runs).flatMap((run) => [...run.text.replace(/\s+/g, '').replaceAll(MARK, '')]
    .map((letter) => `${letter}${run.italic ? ' italic' : ''}${run.bold ? ' bold' : ''} ${run.href ?? ''}`)).join('\n');

/** A paragraph with a list sign in front of its words is the same paragraph without it.
 * @param {Seen[]} list @param {string[]} signs @returns {Seen[]} */
function withoutSigns(list, signs) {
  if (!signs.length) return list;
  return list.map((each) => {
    const text = tidy(each.text), sign = signs.find((s) => text.startsWith(`${s} `));
    if (!sign) return each;
    /** @type {Run[]} */ const runs = [];
    let drop = sign.length;
    for (const run of each.runs) {
      const lead = drop ? run.text.length - run.text.trimStart().length : 0, cut = drop ? lead + drop : 0;
      runs.push({ ...run, text: run.text.slice(cut) });
      drop = Math.max(0, cut - run.text.length);
    }
    return { ...each, text: text.slice(sign.length + 1), runs };
  });
}

/** No paragraph lies over the next. @param {Seen[]} page */
export const apart = (page) => page.every(({ box }, i) => !i || !box || !page[i - 1].box
  || box[1] >= page[i - 1].box[3] - 1.5);

const unmarked = (/** @type {string} */ text) => text.replaceAll(MARK, '');
const letters = (/** @type {string[]} */ texts) => [...unmarked(texts.join('')).replace(/\s+/g, '')];

/** One reading against what should be there. With `letters` it counts letters and not words, as joining two paragraphs
 * joins the words at the seam. `caret` is false when only the typed letter is in another place.
 * @param {Unit[]} want @param {Seen[]} list @param {{ signs?: string[], letters?: boolean }} [rule] */
export function compare(want, list, { signs = [], letters: single = false } = {}) {
  const got = withoutSigns(list, signs), texts = got.map((each) => tidy(each.text)), right = want.map(textOf);
  const units = single ? letters : words, counted = countWords(units(right), units(texts));
  const exact = !counted.lost && !counted.moved && !counted.extra, split = sameSplit(want, texts);
  const same = (/** @type {string[]} */ all) => JSON.stringify(all.map((text) => tidy(unmarked(text))));
  const caret = split || !single || same(right) !== same(texts);
  return { ...counted, split: split || !caret, caret,
    format: exact && looks(want.map((unit) => ({ kind: unit.kind, runs: runsOf(unit) }))) === looks(got) };
}

/** The verdict on one case, and why it is not passed. `lost`, `moved` and `extra` are the worst of the readings.
 * @param {Unit[]} want @param {Found} found
 * @param {{ signs?: string[], letters?: boolean, start?: Unit[], refusable?: boolean }} [rule] */
export function judge(want, found, { start, refusable = false, ...rule } = {}) {
  // A text may be turned away whole, if the author is told and nothing of the page has changed.
  if (refusable && start && found.said?.length && judge(start, { ...found, said: [] }).passed)
    return { ...judge(start, { ...found, said: [] }), refused: true };
  const [page, saved, again] = [found.page, found.saved, found.again].map((list) => compare(want, list, rule));
  const all = [page, saved, again], most = (/** @type {'lost' | 'moved' | 'extra'} */ key) =>
    Math.max(...all.map((each) => each[key]));
  const same = (/** @type {Seen[]} */ list) => JSON.stringify([list.map((each) => tidy(each.text)), looks(list)]);
  const checks = {
    words: !most('lost') && !most('moved'), split: all.every((each) => each.split),
    format: all.every((each) => each.format), caret: all.every((each) => each.caret),
    saved: same(found.page) === same(found.saved) && same(found.saved) === same(found.again),
    apart: apart(found.page) && apart(found.again), safe: !found.ran && !found.unsafe,
  };
  const why = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  return { passed: !why.length, lost: most('lost'), moved: most('moved'), extra: most('extra'), ...checks, why };
}

const NAMES = { picture: /\b(image|picture|photo|figure)\b/i, list: /\blist\b/i,
  heading: /\b(heading|headline|title)\b/i, field: /\b(field|filled|fills|bound|connected|linked)\b/i };
/** A note that says why a paragraph could not be joined names what is in the way.
 * @param {string[]} said text that came into view @param {keyof typeof NAMES} kind */
export const saysWhy = (said, kind) => said.some((text) => NAMES[kind].test(text)
  && text.trim().split(/\s+/).length > 2);

/** @typedef {{ text: string, top: number }[]} State what the page shows at one moment, and where */
/** @param {State} a @param {State} b */
export const sameState = (a, b) => a.length === b.length
  && a.every((each, i) => each.text === b[i].text && Math.abs(each.top - b[i].top) <= 4);

/** Undo and redo all the way. `made` holds the page before the first step and after each one, `pastes` the
 * places in it right after a paste.
 * @param {State[]} made @param {State[]} back @param {State[]} forth @param {number[]} pastes */
export function judgeSteps(made, back, forth, pastes) {
  const once = (/** @type {State[]} */ list) => list.filter((each, i) => !i || !sameState(each, list[i - 1]));
  const end = made[made.length - 1], down = once([end, ...back]), up = once([down[down.length - 1], ...forth]);
  const why = [];
  if (!sameState(down[down.length - 1], made[0])) why.push('undo stops early');
  if (!sameState(up[up.length - 1], end)) why.push('redo stops early');
  let at = 0;
  const places = [...made].reverse().map((state) => {
    const found = down.findIndex((each, i) => i >= at && sameState(each, state));
    if (found >= 0) at = found;
    return found;
  }).reverse();
  if (places.includes(-1)) why.push('a step is skipped');
  else if (pastes.some((i) => places[i - 1] !== places[i] + 1)) why.push('a paste is not one step');
  const turned = [...up].reverse();
  if (turned.length !== down.length || !turned.every((each, i) => sameState(each, down[i])))
    why.push('redo passes other places than undo');
  return { passed: !why.length, why, undo: down.length - 1, redo: up.length - 1 };
}

/** How far the caret moved sideways on its way to the next line, at most one letter's width.
 * @param {number} from @param {{ x: number, letter: number }} to */
export function judgeColumn(from, to) {
  const px = Math.round(Math.abs(to.x - from) * 10) / 10, letters = Math.round(px / to.letter * 100) / 100;
  return { px, letters, passed: letters <= 1 };
}
