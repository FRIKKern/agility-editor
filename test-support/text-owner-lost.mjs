// A save whose answer never came (docs/TEXT-OWNER.md, rule 7), in every order of what can happen: the page was stored
// or not, someone else saved after it or not, and then the author saves again, writes on or takes the words back.
// Nobody's words are written over, nobody is blamed for the author's own save, and "Saved" is said only when it is so.
// And once with nobody there: the server comes back, and the page saves by itself.
import { AUTHOR_NEXT } from './own-tries.mjs';
import { CTRL, ONE, soon, TITLE, TWO } from './text-owner-author.mjs';
import { both, failure } from './text-owner-saving.mjs';
import { ELSEWHERE, SAVED } from './text-owner-words.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
const MINE = `${ONE} Mine.`, THEIRS = 'A new title.';
const NEXT = /** @type {[string, (a: Author) => Promise<void>, string[]][]} */ ([
  ['it is saved again', (a) => a.pressOn(a.at === 'app' ? `document.querySelector('#save')`
    : `document.querySelector('#retry-save [data-slot=button]')`), [MINE, TWO]],
  ['the author writes on', async (a) => {
    await a.open('p2');
    await a.type(' More.');
    await a.press('Escape');
  }, [MINE, `${TWO} More.`]],
  ['the author takes it back', async (a) => {
    await a.choose('p2');
    await a.press('z', CTRL);
  }, [ONE, TWO]],
]);

const SENT = /** @type {const} */ ([['stored', 'was stored'], ['lost', 'was not stored']]);
const ORDERS = SENT.flatMap(([how, was]) =>
  [false, true].flatMap((other) => NEXT.flatMap(([then, next, want]) => both(
    `an answer is lost, the page ${was}${other ? ', someone else saves' : ''}, and ${then}`, async (a) => {
      // The next save is the author's, however long the case takes.
      if (a.at === 'page') await a.evaluate(AUTHOR_NEXT);
      a.server.answer({ how });
      await a.open('p1');
      await a.type(' Mine.');
      await a.press('Escape');
      await a.rest();
      if ((await a.stored()).includes(MINE) !== (how === 'stored')) throw new Error('the server did something else');
      const unsure = await failure(a, how);
      if (other) await a.server.elsewhere((section) => { section.blocks[0].heading = THEIRS; });
      const before = await a.server.version();
      a.server.answer();
      await next(a);
      await a.rest(1500);
      const said = await a.hears(), page = await a.words(), stored = await a.stored(), saw = { said, page, stored };
      if (!other) {
        if (ELSEWHERE.test(said)) return { why: [...unsure, 'blames someone else'], ...saw };
        const again = then === NEXT[0][0] && how === 'stored' && await a.server.version() !== before;
        const end = await a.ends([TITLE, ...want]);
        return { ...end, said, why: [...unsure, ...again ? ['the same page is written twice'] : [], ...end.why] };
      }
      const why = [...unsure, ...await a.saysSaved() ? ['says that all is saved'] : []];
      if (stored[0] !== THEIRS) why.push('someone else’s words are written over');
      if (await a.server.version() !== before) why.push('something is written on top');
      if (JSON.stringify(page) !== JSON.stringify([TITLE, ...want])) why.push('the page');
      if (!ELSEWHERE.test(said)) why.push('the author is not told');
      return { why, ...saw };
    }))));

/** The page's own try (../src/chrome/save-again.js), so AUTHOR_NEXT isn't here. Only Agility's own page tries. The save
 * is refused for as long as the case says so, and then the case waits for the page to say that it is saved.
 * @type {import('./text-owner-saving.mjs').Case} */
const BACK = { name: 'the server comes back, and the author does nothing', at: 'page', async run(a) {
  a.server.answer({ how: 500 });
  await a.open('p1');
  await a.type(' Mine.');
  await a.press('Escape');
  await a.rest();
  const why = await failure(a, 500);
  if (!await a.warns()) why.push('leaving does not ask');
  if ((await a.stored()).includes(MINE)) throw new Error('the server did something else');
  a.server.answer();
  // The most it may take, on a machine so slow that a few tries were refused first.
  if (!await soon(async () => SAVED.test(await a.said()), 60000)) why.push('does not say that it is saved');
  const said = await a.said(), end = await a.ends([TITLE, MINE, TWO]);
  return { ...end, said, why: [...why, ...end.why] };
} };

export const LOST = [...ORDERS, BACK];
