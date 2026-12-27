// An answer, someone else's version, an agent's step or a lock comes while a box is open (docs/TEXT-OWNER.md, rules
// 2, 3 and 6), and a move by key is held while a save starts and ends.
import { ALT, CTRL, ONE, TITLE, TWO } from './text-owner-author.mjs';
import { FORM, MORE, PANEL, settle, TEXT, through } from './text-owner-boxes.mjs';
import { must } from './text-owner-order.mjs';
import { both } from './text-owner-saving.mjs';
import { ELSEWHERE, KEPT, LOCKED } from './text-owner-words.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
const THEIRS = 'From someone else.', HELPER = { agent: { name: 'helper', token: 'test-only' } };
const MORE_TITLE = `${TITLE} And more`;
/** The author's words met another version: they are still there, the other version is still stored, and the author is
 * told. @param {Author} a @param {import('./text-owner-boxes.mjs').Box} box @param {string[]} why
 * @param {number} [down] so long the button is held on Apply, in ms */
async function refused(a, box, why, down) {
  a.server.answer();
  await a.applyForm(down);
  if (await a.evaluate(`!!document.activeElement.closest('.inspector')`)) await a.press('Tab');
  if (await a.writing()) await a.press('Escape');
  await a.rest();
  const page = await a.words(), stored = await a.stored(), said = await a.hears();
  if (!page.includes(box.after)) why.push('letters are lost');
  if (stored[2] !== THEIRS) why.push('someone else’s words are written over');
  if (!ELSEWHERE.test(said)) why.push('the author is not told');
  why.push(...await a.honest());
  return { why: [...new Set(why)], page, stored, said };
}
/** The host locks the page: the words stay, they still count, and the author is told both. They are looked for again
 * when the author has left the box. @param {Author} a @param {string} words */
async function locked(a, words) {
  const before = await a.there();
  await a.evaluate(`document.querySelector('bp-agility').readOnly = true`);
  await a.react(700);
  const said = (await a.told()).filter((/** @type {string} */ line) => !before.includes(line)).join('\n'), why = [];
  if (!LOCKED.test(said)) why.push('the author is not told of the lock');
  if (!KEPT.test(said)) why.push('the author is not told of the words');
  for (const left of ['', ' once the box is left']) {
    if (left) {
      const at = await a.evaluate('window.box = document.activeElement, box.localName');
      await a.press('Tab');
      await a.react();
      must(at === 'textarea' || at === 'input', 'no box was open');
      if (await a.evaluate('document.activeElement === box')) why.push('the box can’t be left');
    }
    if (!await a.holds(words)) why.push(`letters are lost${left}`);
    if (!await a.warns()) why.push(`leaving does not ask${left}`);
  }
  return { why, said };
}

/** An answer, a refusal, an agent or a lock comes while a box is open, and the author writes on. @type {Case[]} */
const ANSWERED = [
  ...[FORM, PANEL].flatMap((box) => both(`a save is answered while ${box.kind} is open`, async (a) => {
    await a.open('p2');
    a.hold();
    await a.type(' Earlier.');
    await a.press('Escape');
    // An app waits a little before it saves, and doesn't save with the form open.
    await a.sent();
    const why = await through(a, box, a.answered);
    a.server.answer();
    return settle(a, box.page(box.after).map((each) => each === TWO ? `${TWO} Earlier.` : each), why);
  }).slice(0, box === PANEL ? 1 : 2)),
  ...[TEXT, FORM, PANEL].map((box) => /** @type {Case} */ ({ at: 'page',
    name: `someone else’s version is told of while ${box.kind} is open`, async run(a) {
      await a.server.elsewhere((section) => { section.blocks[2].text = THEIRS; });
      await a.open('p2');
      a.hold();
      await a.type(' Earlier.');
      await a.press('Escape');
      await a.sent();
      const why = await through(a, box, a.answered);
      return refused(a, box, why);
    } })),
  /** @type {Case} */ ({ name: 'a field gets another title while a text is open', at: 'page',
    start: { fields: [{ name: 'summary', title: 'Summary', type: 'string' }] }, async run(a) {
      await a.open('p1');
      a.hold({ change: (draft) => { draft.fields[0].title = 'Short text'; } });
      await a.type('\nOil\n');
      await a.sent();
      await a.during(() => a.type('Wi'));
      await a.answered();
      const why = await a.writing() ? [] : ['the text is closed'];
      await a.type('ck');
      return settle(a, [TITLE, ONE, 'Oil', 'Wick', TWO], why);
    } }),
  ...[TEXT, FORM, PANEL].map((box) => /** @type {Case} */ ({ at: 'page', start: HELPER,
    name: `an agent changes another paragraph while ${box.kind} is open`, async run(a) {
      const why = await through(a, box, () => a.agent('p2', THEIRS));
      // The author's words are sent first, and the server refuses them as another version.
      return refused(a, box, why);
    } })),
  // A hand holds the button so long. The step came in under it, and took the click with it.
  { name: 'an agent changes another paragraph while the form is open, and Apply is pressed slowly', at: 'page',
    start: HELPER, async run(a) {
      return refused(a, FORM, await through(a, FORM, () => a.agent('p2', THEIRS)), 120);
    } },
  { name: 'an agent changes another paragraph while a text is open that nobody writes in', at: 'page', start: HELPER,
    async run(a) {
      await a.open('p1');
      await a.agent('p2', THEIRS);
      const why = await a.writing() ? [] : ['the text is closed'];
      if ((await a.words())[2] !== TWO) why.push('the agent’s step comes into the page meanwhile');
      const before = await a.there();
      if (await a.writing()) await a.press('Escape');
      await a.rest();
      const page = await a.words(), said = (await a.told()).filter((/** @type {string} */ line) =>
        !before.includes(line));
      if (page[2] !== THEIRS) why.push('the agent’s step does not come');
      if (!said.length) why.push('the author is not told');
      const step = await a.evaluate(`${a.button('Undo')}.title`);
      if (!step.includes('helper')) why.push('Undo does not say whose step it is');
      await a.choose('h1');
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

/** A move that is under way when a save is answered, and when the next one starts. `hold` does something in the middle.
 * @param {string} name @param {(a: Author, middle?: () => Promise<void>) => Promise<void>} hold
 * @param {(a: Author) => Promise<string[]>} landed @returns {Case[]} */
const held = (name, hold, landed) => [
  ...both(`${name} with nothing to save`, async (a) => {
    await a.choose('p1');
    await hold(a);
    await a.rest();
    return { why: [...await landed(a), ...await a.honest()] };
  }),
  ...both(`${name} is held while a save is answered`, async (a) => {
    await a.open('p2');
    a.hold();
    await a.type(' Earlier.');
    await a.press('Escape');
    await a.sent();
    await a.during(() => a.choose('p1'));
    await hold(a, a.answered);
    a.server.answer();
    await a.rest();
    return { why: [...await landed(a), ...await a.honest()], stored: await a.stored() };
  }),
  ...both(`${name} is held while the next save starts`, async (a) => {
    await a.open('p2');
    a.hold();
    await a.type(' Earlier.');
    await a.press('Escape');
    await a.sent();
    await a.during(async () => {
      await a.open('p1');
      await a.type(' And more');
      await a.press('Escape');
    });
    await hold(a, async () => {
      await a.answered();
      await a.sent();
      a.underway();
    });
    a.server.answer();
    await a.rest();
    return { why: [...await landed(a), ...await a.honest()], stored: await a.stored() };
  }),
];
const release = (/** @type {Author} */ a) => a.send('Input.dispatchKeyEvent',
  { type: 'keyUp', key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers: 0 });
const landed = async (/** @type {Author} */ a) => (await a.server.stored()).layout.frames.wide.places.p1.area[1] === 9
  ? [] : ['the move is cut short'];

export const MOVES = [
  // Four columns to the right, one at a time, before Alt is let go.
  ...held('a move sideways by key', async (a, middle) => {
    for (let i = 0; i < 4; i++) {
      await a.press('ArrowRight', ALT);
      await a.react(200);
      if (i === 1) await middle?.();
    }
    await release(a);
  }, landed),
  ...held('a block lifted with Space', async (a, middle) => {
    await a.press(' ');
    for (let i = 0; i < 4; i++) {
      await a.react(200);
      await a.press('ArrowRight');
      if (i === 1) await middle?.();
    }
    await a.press(' ');
  }, landed),
];
export const MEANWHILE = [...ANSWERED];
