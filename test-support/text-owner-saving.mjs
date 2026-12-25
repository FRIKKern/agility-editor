// Writing on while a save is on its way (docs/TEXT-OWNER.md, rules 1, 5 and 7): letters, the open text, what is said.
import { setTimeout as sleep } from 'node:timers/promises';
import { AUTHOR_NEXT } from './own-tries.mjs';
import { ONE, TITLE, TWO } from './text-owner-author.mjs';
import { must } from './text-owner-order.mjs';
import { ELSEWHERE, KEPT, NOT_SAVED, REASON, SAVING as BUSY } from './text-owner-words.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** What a case found wrong, each in the same few words every time, and what it saw.
 * @typedef {{ why: string[], [saw: string]: unknown }} Found */
/** @typedef {{ name: string, at: 'page' | 'app', start?: object, run: (a: Author) => Promise<Found> }} Case */
export const FIVE = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam'];
export const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);
export const lines = (/** @type {string[]} */ ...between) => [TITLE, ONE, ...between, TWO];

/** The same case on Agility's own page and in an app. @param {string} name @param {Case['run']} run
 * @param {object} [start] @returns {Case[]} */
export const both = (name, run, start) => /** @type {const} */ (['page', 'app']).map((at) =>
  ({ name, at, start, run }));

/** Opens the first paragraph, and starts a new one below it. @param {Author} a */
export async function begin(a) {
  await a.open('p1');
  await a.press('Enter');
  await sleep(60);
}

/** What the author is told once a save has failed: that it isn't saved, or not confirmed, and the server's reason.
 * @param {Author} a @param {import('./text-owner-servers.mjs').Answer['how']} how */
export async function failure(a, how) {
  const said = await a.hears(), why = [];
  if (BUSY.test(said)) why.push('goes on saying that it saves');
  if (!NOT_SAVED.test(said)) why.push('does not say that it is not saved');
  if (typeof how === 'number' && !REASON.test(said)) why.push('does not say why');
  if (how === 422 && !KEPT.test(said)) why.push('does not say that the words are here');
  return why;
}

/** Five short paragraphs, each ended while a save is on its way, and then more in the last. The answers come while it
 * is open. `ahead`: how many paragraphs are ended before each answer; none when every save is answered at once.
 * @param {string} name @param {number} ahead @param {import('./text-owner-servers.mjs').Answer['how']} [how]
 * @param {object} [start] */
const writesOn = (name, ahead, how = '', start) => both(`writing on, ${name}`, async (a) => {
  const other = how === 409, fails = how === 'lost' || (typeof how === 'number' && !other), why = [];
  // `sent` takes any save for the author's, so the page's own must not come after one that failed.
  if (fails && a.at === 'page') await a.evaluate(AUTHOR_NEXT);
  await begin(a);
  if (other) await a.server.elsewhere((section) => { section.blocks[0].heading = 'Someone else’s title'; });
  const left = FIVE.map((word, i) => i < 4 ? `${word}\n` : word);
  const next = (/** @type {number} */ count) => a.type(left.splice(0, count).join(''));
  if (ahead) a.hold({ how: other ? '' : how });
  await a.listen();
  if (!ahead) {
    await next(5);
    await a.rest();
    must(a.server.answered.length, 'no save was answered');
  } else if (how === 'never') {
    await next(1);
    await a.sent();
    await a.during(async () => {
      await next(4);
      await a.react(1500);
    });
  } else for (await next(1); left.length;) {
    await a.sent();
    // After a save that failed, only a new edit sends the next.
    await a.during(() => next(fails && left.length === 2 ? 2 : Math.min(ahead, Math.max(1, left.length - 1))));
    await a.answered();
    if (fails) {
      why.push(...await failure(a, how));
      if (left.length) await next(1);
    }
    if (other) {
      a.server.answer();
      await next(4);
    }
  }
  await a.type(' and more');
  const page = await a.words(), want = lines(...FIVE.slice(0, -1), 'Jam and more');
  if (!same(page, want)) why.push('letters are lost');
  if (!await a.writing()) why.push('the text is closed');
  why.push(...await a.honest({ box: true }));
  const { why: early, heard } = await a.falseWords();
  why.push(...early);
  if (ahead && !heard.some((line) => BUSY.test(line))) why.push('never says that it saves');
  if (how === 'never' && !BUSY.test(await a.hears())) why.push('gives up saying that it saves');
  if (!other && how !== 'never') {
    const end = await a.ends(want);
    return { ...end, why: [...new Set([...why, ...end.why])], written: page, heard };
  }
  if (await a.writing()) await a.press('Escape');
  if (other) await a.rest(); else await a.during(() => a.react(1500));
  const now = await a.words(), stored = await a.stored();
  if (!same(now, want)) why.push('the page');
  if (stored[0] !== (other ? 'Someone else’s title' : TITLE) || stored.length !== 3) why.push('what is stored');
  why.push(...await a.honest({ sent: how === 'never' }));
  if (other && !ELSEWHERE.test(await a.hears())) why.push('the author is not told');
  return { why: [...new Set(why)], page: now, stored, heard };
}, start);

export const SAVING = [
  ...writesOn('an answer at once', 0), ...writesOn('answers one paragraph late', 1),
  ...writesOn('answers three paragraphs late', 3),
  ...writesOn('answers one paragraph late, in a narrow window', 1, '', { width: 390 }),
  ...writesOn('saves that fail with 500', 1, 500), ...writesOn('saves that are refused with 422', 1, 422),
  ...writesOn('someone else’s version', 1, 409), ...writesOn('a connection that breaks', 1, 'lost'),
  ...writesOn('no answer at all', 1, 'never'),
];
