// A page whose layout for narrow windows the author arranged by hand (P2): other blocks first, two of them side by
// side. A paste or a join in the last paragraph there leaves every other block where the author put it. Read as
// drawn at 390.
import { between } from './one-text-blocks.mjs';
import { ABOVE, BELOW, HEAD, pasted, readCases, textOf } from './one-text-judge.mjs';
import { paragraph, rule, text, under, WORDS } from './one-text-keys.mjs';
import { phoneChanges } from './one-text-steps.mjs';

/** @typedef {import('./one-text-case.mjs').Case} Case */
const LAST = 'Last, a hook holds a coat.', OTHERS = [HEAD, BELOW, LAST];
/** The author's order on a phone: rows and columns, eight columns wide. */
export const PHONE = { below: [1, 1, 3, 5], last: [1, 5, 3, 9], h1: [3, 1, 5, 9], above: [5, 1, 7, 9],
  target: [7, 1, 9, 9] };
const blocksOf = (/** @type {string} */ words) => [...between(words), paragraph('last', LAST)];

/** @param {string} words the target's @returns {Case['after']} */
const phoneKept = (words) => async (got, page) => {
  const read = async () => {
    await page.resize(390);
    await page.rest(400);
    const seen = await page.page();
    await page.resize(1440);
    return seen;
  };
  const now = await read();
  await page.fresh(blocksOf(words), undefined, PHONE);
  return phoneChanges(await read(), now, got.page, OTHERS);
};

const FIRST = readCases()[0], SPLIT = 'Before  after', PASTED = pasted(FIRST, 'middle').slice(1, -1);
const JOINED = text(ABOVE + WORDS), [h1, above, , below, last] = blocksOf(WORDS), { target: _, ...FEWER } = PHONE;
/** @type {Case[]} */
export const PHONE_CASES = [
  { name: 'P2', place: 'phone layout after a paste', blocks: blocksOf(SPLIT), phone: PHONE,
    want: under(...PASTED, text(BELOW), text(LAST)),
    hand: [h1, above, ...PASTED.slice(1).map((unit, i) => paragraph(i ? `new${i}` : 'target', textOf(unit))), below,
      last],
    handPhone: { ...PHONE, new1: [9, 1, 10, 9], new2: [10, 1, 11, 9] },
    async act(page) {
      await page.copy(FIRST);
      await page.open(SPLIT, { right: 7 });
      await page.paste();
      return {};
    },
    after: phoneKept(SPLIT) },
  { name: 'P2', place: 'phone layout after a join', blocks: blocksOf(WORDS), phone: PHONE, rule,
    want: under(JOINED, text(BELOW), text(LAST)), hand: [h1, { ...above, text: textOf(JOINED) }, below, last],
    handPhone: FEWER,
    async act(page) {
      await page.open(WORDS, { right: 0 });
      await page.hit('Backspace');
      return {};
    },
    after: phoneKept(WORDS) },
];
