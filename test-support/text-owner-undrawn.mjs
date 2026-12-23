// The page can't be drawn after a step (docs/TEXT-OWNER.md, the last row): the step is kept and sent, and the author is
// told. When the save fails too, that is told first, and nothing says to reload: that would lose the step.
import { ONE } from './text-owner-author.mjs';
import { both, failure } from './text-owner-saving.mjs';
import { NOT_SAVED, WRONG } from './text-owner-words.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
const MINE = `${ONE} Mine.`;
/** Writes in a paragraph, and ends it as the page can't be drawn, once. @param {Author} a
 * @returns {Promise<string>} what is said that wasn't there before */
async function step(a) {
  await a.open('p1');
  await a.type(' Mine.');
  await a.evaluate(`(() => { const make = document.createElement; let left = 1;
    document.createElement = function (name, ...rest) {
      if (left && name === 'div') { left--; throw new Error('It can’t be drawn.'); }
      return make.call(this, name, ...rest); }; })()`);
  const before = await a.there();
  await a.press('Escape');
  await a.rest(2000);
  const told = (await a.told()).filter((/** @type {string} */ line) => !before.includes(line));
  return [await a.said(), ...told].join('\n');
}

/** @type {import('./text-owner-saving.mjs').Case[]} */
export const UNDRAWN = [
  ...both('the page can’t be drawn after a step', async (a) => {
    const said = await step(a), stored = await a.stored();
    const why = stored.includes(MINE) ? [] : ['the step is not saved'];
    if (!WRONG.test(said)) why.push('the author is not told');
    if (!stored.includes(MINE) && await a.saysSaved()) why.push('says that all is saved');
    return { why, stored, said };
  }),
  ...both('the page can’t be drawn after a step, and the save fails', async (a) => {
    a.server.answer({ how: 422 });
    const said = await step(a), why = await failure(a, 422);
    // On Agility's own page the bar has one place for words, and this goes first there.
    if (!(await a.told()).some((/** @type {string} */ line) => NOT_SAVED.test(line)))
      why.push('is not told first that it is not saved');
    if (/\breload/i.test(await a.hears())) why.push('is told to reload');
    return { why: [...why, ...await a.honest()], said };
  }),
];
