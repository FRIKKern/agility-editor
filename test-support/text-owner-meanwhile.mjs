// An answer, someone else's version, an agent's step or a lock comes while a box is open (docs/TEXT-OWNER.md, rules
// 2, 3 and 6), and a move by key is held while a save starts and ends.
import { setTimeout as sleep } from 'node:timers/promises';
import { ALT, CTRL, ONE, TITLE, TWO } from './text-owner-author.mjs';
import { FORM, MORE, PANEL, settle, TEXT, through } from './text-owner-boxes.mjs';
import { both, ELSEWHERE } from './text-owner-saving.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
const THEIRS = 'From someone else.', HELPER = { agent: { name: 'helper', token: 'test-only' } };
const MORE_TITLE = `${TITLE} And more`;
/** The author's words met another version: they are still there, the other version is still stored, and the author is
 * told. @param {Author} a @param {import('./text-owner-boxes.mjs').Box} box @param {string[]} why */
async function refused(a, box, why) {
  a.server.answer();
  await a.applyForm();
  if (await a.evaluate(`!!document.activeElement.closest('.inspector')`)) await a.press('Tab');
  if (await a.writing()) await a.press('Escape');
  await a.rest();
  const page = await a.words(), stored = await a.stored(), said = await a.said();
  if (!page.includes(box.after)) why.push('letters are lost');
  if (stored[2] !== THEIRS) why.push('someone else’s words are written over');
  if (!ELSEWHERE.test(said)) why.push('the author is not told');
  why.push(...await a.honest());
  return { why: [...new Set(why)], page, stored, said };
}
/** The host locks the page: the words stay, they still count, and the author is told both. @param {Author} a
 * @param {string} words */
async function locked(a, words) {
  const before = await a.told();
  await a.evaluate(`document.querySelector('bp-agility').readOnly = true`);
  await sleep(700);
  const said = (await a.told()).filter((/** @type {string} */ line) => !before.includes(line)).join(' '), why = [];
  if (!/lock|read-only|can.t be (edited|changed)/i.test(said)) why.push('the author is not told of the lock');
  if (!/words|wrote|written|edits?\b/i.test(said)) why.push('the author is not told of the words');
  if (!await a.holds(words)) why.push('letters are lost');
  if (!await a.warns()) why.push('leaving does not ask');
  return { why, said };
}

/** An answer, a refusal, an agent or a lock comes while a box is open, and the author writes on. @type {Case[]} */
const ANSWERED = [
  ...[FORM, PANEL].flatMap((box) => both(`a save is answered while ${box.kind} is open`, async (a) => {
    await a.open('p2');
    a.server.answer({ after: 2500 });
    await a.type(' Earlier.');
    await a.press('Escape');
    // An app waits a little before it saves, and doesn't save with the form open.
    await a.sent();
    const answered = a.server.answered.length, why = await through(a, box, () => sleep(3000));
    if (a.server.answered.length === answered) throw new Error('no answer came');
    return settle(a, box.page(box.after).map((each) => each === TWO ? `${TWO} Earlier.` : each), why);
  }).slice(0, box === PANEL ? 1 : 2)),
  ...[TEXT, FORM, PANEL].map((box) => /** @type {Case} */ ({ at: 'page',
    name: `someone else’s version is told of while ${box.kind} is open`, async run(a) {
      await a.server.elsewhere((section) => { section.blocks[2].text = THEIRS; });
      a.server.answer({ after: 2500 });
      await a.open('p2');
      await a.type(' Earlier.');
      await a.press('Escape');
      const why = await through(a, box, () => sleep(3000));
      return refused(a, box, why);
    } })),
  /** @type {Case} */ ({ name: 'a field gets another title while a text is open', at: 'page',
    start: { fields: [{ name: 'summary', title: 'Summary', type: 'string' }] }, async run(a) {
      await a.open('p1');
      a.server.answer({ after: 1500, change: (draft) => { draft.fields[0].title = 'Short text'; } });
      await a.type('\nOil\nWi');
      await sleep(2200);
      const why = await a.writing() ? [] : ['the text is closed'];
      await a.type('ck');
      return settle(a, [TITLE, ONE, 'Oil', 'Wick', TWO], why);
    } }),
  ...[TEXT, FORM, PANEL].map((box) => /** @type {Case} */ ({ at: 'page', start: HELPER,
    name: `an agent changes another paragraph while ${box.kind} is open`, async run(a) {
      const why = await through(a, box, async () => {
        await a.server.agent('p2', THEIRS);
        await sleep(1200);
      });
      // The author's words are sent first, and the server refuses them as another version.
      return refused(a, box, why);
    } })),
  { name: 'an agent changes another paragraph while a text is open that nobody writes in', at: 'page', start: HELPER,
    async run(a) {
      await a.open('p1');
      await a.server.agent('p2', THEIRS);
      await sleep(1200);
      const why = await a.writing() ? [] : ['the text is closed'], before = await a.told();
      if (await a.writing()) await a.press('Escape');
      await a.rest();
      const page = await a.words(), said = (await a.told()).filter((/** @type {string} */ line) =>
        !before.includes(line));
      if (page[2] !== THEIRS) why.push('the agent’s step does not come');
      if (!said.length) why.push('the author is not told');
      const step = await a.evaluate(`${a.button('Undo')}.title`);
      if (!step.includes('helper')) why.push('Undo does not say whose step it is');
      await a.pressOn(a.block('h1'), 1, 5);
      await a.press('z', CTRL);
      const end = await a.ends([TITLE, ONE, TWO]);
      return { ...end, why: [...new Set([...why, ...end.why])], step, said };
    } },
  { name: 'a lock while words are in a panel field', at: 'page', async run(a) {
    await PANEL.open(a);
    await a.type(' And more');
    return locked(a, MORE_TITLE);
  } },
  ...both('a lock while words are in a text', async (a) => {
    await a.open('p1');
    await a.type(' And more');
    return locked(a, MORE);
  }),
];

/** Held across the answer to one save, and across the start of the next.
 * @param {string} name @param {(a: Author) => Promise<void>} hold @param {(a: Author) => Promise<string[]>} landed
 * @returns {Case[]} */
const held = (name, hold, landed) => [
  ...both(`${name} with nothing to save`, async (a) => {
    await a.pressOn(a.block('p1'), 1, 5);
    await hold(a);
    await a.rest();
    return { why: [...await landed(a), ...await a.honest()] };
  }),
  ...both(`${name} is held while a save starts and is answered`, async (a) => {
    // The app waits a little before it saves, so there the save starts under the move too.
    await a.pressOn(a.block('p2'), 1, 5);
    await a.open('p2');
    a.server.answer({ after: 700 });
    await a.type(' Earlier.');
    await a.press('Escape');
    await a.pressOn(a.block('p1'), 1, 5);
    await hold(a);
    a.server.answer();
    await a.rest();
    return { why: [...await landed(a), ...await a.honest()], stored: await a.stored() };
  }),
  { name: `${name} is held while the next save starts`, at: 'page', async run(a) {
    await a.open('p2');
    a.server.answer({ after: 1500 });
    await a.type(' Earlier.');
    await a.press('Escape');
    const sent = performance.now();
    await a.open('p1');
    await a.type(' And more', 20);
    await a.press('Escape');
    await sleep(Math.max(0, 1100 - (performance.now() - sent)));
    await hold(a);
    a.server.answer();
    await a.rest();
    return { why: [...await landed(a), ...await a.honest()], stored: await a.stored() };
  } },
];
const release = (/** @type {Author} */ a) => a.send('Input.dispatchKeyEvent',
  { type: 'keyUp', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers: 0 });
const landed = async (/** @type {Author} */ a) => (await a.server.stored()).layout.frames.wide.places.p1.area[1] === 9
  ? [] : ['the move is cut short'];

export const MOVES = [
  // Four columns to the right, one at a time, before Alt is let go.
  ...held('a move sideways by key', async (a) => {
    for (let i = 0; i < 4; i++) { await a.press('ArrowRight', ALT); await sleep(350); }
    await release(a);
  }, landed),
  ...held('a block lifted with Space', async (a) => {
    await a.press(' ');
    for (let i = 0; i < 4; i++) { await sleep(350); await a.press('ArrowRight'); }
    await a.press(' ');
  }, landed),
];
export const MEANWHILE = [...ANSWERED];
