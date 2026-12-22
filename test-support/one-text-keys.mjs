// The keys an author presses in and between paragraphs. Where the caret went is shown by the letter X typed there: it
// is found again among the words on the page. The longer cases are in one-text-journeys.mjs.
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { START_IMAGE } from '../scripts/lib/start-page.mjs';
import { between, heading } from './one-text-blocks.mjs';
import { ABOVE, BELOW, HEAD, MARK as X, saysWhy, tidy } from './one-text-judge.mjs';
import { judgeColumn } from './one-text-steps.mjs';
import { SHIFT } from './one-text-tab.mjs';

/** @typedef {import('./one-text-case.mjs').Case} Case */
/** @typedef {import('./one-text-judge.mjs').Unit} Unit */
/** Letters are counted here, not words. */
export const rule = { letters: true };
export const WORDS = 'The lamp stands here.';
export const text = (/** @type {string} */ words) => ({ text: words });
/** The page's paragraphs, with its heading. @param {Unit[]} units @returns {Unit[]} */
export const under = (...units) => [{ text: HEAD, kind: 'heading' }, ...units];
export const paragraph = (/** @type {string} */ id, /** @type {string} */ words) =>
  ({ id, type: 'paragraph', text: words });
const rich = (/** @type {string} */ id, /** @type {import('./one-text-judge.mjs').Run[]} */ runs) =>
  ({ id, type: 'paragraph', content: portableParagraph(runs) });

/** @param {string} name @param {string} place @param {string} words the target's @param {{ right?: number }} where
 * @param {[string, number?, number?]} keys @param {Unit[]} want @param {any[]} [blocks] @returns {Case} */
const press = (name, place, words, where, keys, want, blocks = between(words)) => ({ name, place, blocks, want, rule,
  async act(page) {
    await page.open(words, where);
    await page.hit(...keys);
    await page.rest(250);
    await page.mark();
    return {};
  } });

const above = text(ABOVE), below = text(BELOW);
const here = (/** @type {Unit[]} */ ...units) => under(above, ...units, below);
const SLANT = [{ text: 'A ' }, { text: 'quiet lamp', italic: true }, { text: ' stands here.' }];
const ONE = [{ text: 'A lamp ' }, { text: 'and a quiet corner', italic: true }];
const TWO = [{ text: 'the plan', href: 'https://example.org/plan' }, { text: ' says more.' }];
const string = (/** @type {{ text: string }[]} */ runs) => runs.map((run) => run.text).join('');
const seam = { runs: [...ONE, text(X), ...TWO] };

/** @type {Case[]} */
const SHORT = [
  press('T1', 'in the middle', WORDS, { right: 9 }, ['Enter'], here(text('The lamp'), text(`${X}stands here.`))),
  press('T1', 'in italic words', string(SLANT), { right: 8 }, ['Enter'], here(
    { runs: [{ text: 'A ' }, { text: 'quiet', italic: true }] },
    { runs: [text(X), { text: 'lamp', italic: true }, { text: ' stands here.' }] }),
  between(rich('target', SLANT))),
  press('T2', 'at the end', WORDS, {}, ['Enter'], here(text(WORDS), text(X))),
  press('T3', 'in the middle', WORDS, { right: 9 }, ['Enter', SHIFT], here(text(`The lamp\n${X}stands here.`))),
  press('T4', 'plain words', WORDS, { right: 0 }, ['Backspace'], under(text(`${ABOVE}${X}${WORDS}`), below)),
  press('T4', 'italic and a link', string(TWO), { right: 0 }, ['Backspace'], under(seam, below),
    [heading, rich('above', ONE), rich('target', TWO), paragraph('below', BELOW)]),
  press('T5', 'plain words', WORDS, {}, ['Delete'], under(above, text(`${WORDS}${X}${BELOW}`))),
  press('T5', 'italic and a link', string(ONE), {}, ['Delete'], under(above, seam),
    [heading, paragraph('above', ABOVE), rich('target', ONE), rich('below', TWO)]),
  press('T8', 'left from the start', WORDS, { right: 0 }, ['ArrowLeft'],
    under(text(`${ABOVE}${X}`), text(WORDS), below)),
  press('T8', 'right from the end', WORDS, {}, ['ArrowRight'], under(above, text(WORDS), text(`${X}${BELOW}`))),
  press('T11', 'to the right', WORDS, { right: 4 }, ['ArrowRight', SHIFT, 4], here(text(`The ${X} stands here.`))),
  press('T11', 'to the left', WORDS, {}, ['ArrowLeft', SHIFT, 5], here(text(`The lamp stands ${X}`))),
];

/** What stands above the paragraph: its kind, the block, its words on the page, and the document's field values.
 * @type {['picture' | 'list' | 'heading' | 'field', any, Unit[], object?][]} */
const NEIGHBOURS = [
  ['picture', { id: 'above', type: 'image', src: START_IMAGE, alt: 'A dark shape' },
    [{ text: '[picture] A dark shape', kind: 'picture' }]],
  ['list', { id: 'above', type: 'list', items: ['Oil', 'Wick'] }, [text('Oil'), text('Wick')]],
  ['heading', null, []],
  ['field', { id: 'above', type: 'paragraph', text: 'Words from a field.', binding: { field: 'summary' } },
    [text('Words from a field.')], { summary: 'Words from a field.' }],
];
/** Nothing is joined with these, nothing is deleted, and the author reads why. */
const REFUSED = NEIGHBOURS.map(([kind, block, words, values]) => {
  const blocks = [heading, ...block ? [block] : [], paragraph('target', WORDS), paragraph('below', BELOW)];
  const hand = blocks.map((each) => each.id === 'target' ? { ...each, text: X + WORDS } : each);
  return /** @type {Case} */ ({ name: 'T6', place: `under a ${kind}`, blocks, values, hand, rule,
    want: under(...words, text(X + WORDS), below),
    async act(page, say) {
      await page.open(WORDS, { right: 0 });
      const before = await page.notes();
      await page.hit('Backspace');
      let said = /** @type {string[]} */ ([]);
      for (let i = 0; i < 10 && !saysWhy(said, kind); i++) {
        await sleep(100);
        said = (await page.notes()).filter((each) => !before.includes(each));
      }
      await page.mark();
      say({ said });
      return { why: saysWhy(said, kind) ? [] : ['no note says why'] };
    },
    // What is in the way is saved as it was, field by field. The words of every paragraph are the judge's to compare.
    after({ section }) {
      const kept = block ?? heading;
      return isDeepStrictEqual(section.blocks.find((each) => each.id === kept.id), kept) ? []
        : [`the saved ${kind} changed`];
    },
  });
});

const AT = 17, lines = (/** @type {string[]} */ ...each) => each.join('\n');
const UP = lines('This paragraph stands above the other', 'and its second line is the nearest one');
const MID = lines('The caret starts out on this first line', 'or on the second line of the same text');
const DOWN = lines('This paragraph waits below the other', 'and its first line is the nearest one');
const second = (/** @type {string} */ words) => words.indexOf('\n') + 1 + AT;
const marked = (/** @type {string} */ words, /** @type {number} */ at) => words.slice(0, at) + X + words.slice(at);

/** Moves the caret one line and says where it is now, from the letter typed there.
 * @param {import('./one-text-tab.mjs').Page} page @param {string} words @param {number} at @param {string} key
 * @param {string} other the paragraph it should reach @param {number} line and its line, from 0 */
export async function step(page, words, at, key, other, line) {
  await page.open(words, { at, right: at - (words.lastIndexOf('\n', at) + 1) });
  const start = await page.letter(words, at);
  await page.hit(key);
  await page.rest(250);
  await page.mark();
  const all = (await page.page()).map((each) => tidy(each.text)), landed = all.find((each) => each.includes(X)) ?? '';
  const now = landed.indexOf(X);
  if (landed.replace(X, '') !== other || landed.slice(0, now).split('\n').length - 1 !== line)
    return { why: ['caret'], landed };
  const to = await page.letter(landed, now), { px, letters, passed } = judgeColumn(start.inPage,
    { x: to.inPage, letter: to.letter });
  return { why: passed ? [] : ['too far to the side'], px, letters, landed };
}

/** Up from the first line, down from the last: the nearest place on the next line, one letter away at most. */
const COLUMNS = /** @type {[string, number, string, string, number][]} */ ([
  ['up from the first line', AT, 'ArrowUp', UP, 1], ['down from the last line', second(MID), 'ArrowDown', DOWN, 0],
]).map(([place, at, key, other, line]) => {
  const want = (/** @type {string} */ landed) => under(...[UP, MID, DOWN].map((words) =>
    text(words === other ? landed : words)));
  return /** @type {Case} */ ({ name: 'T7', place, rule, want: want(marked(other, line ? second(other) : AT)),
    blocks: [heading, paragraph('above', UP), paragraph('target', MID), paragraph('below', DOWN)],
    async act(page) {
      const { landed, ...row } = await step(page, MID, at, key, other, line);
      return { ...row, want: want(row.px === undefined ? marked(other, 0) : landed) };
    } });
});

export const KEY_CASES = [...SHORT, ...REFUSED, ...COLUMNS];
