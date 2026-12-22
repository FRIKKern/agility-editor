// What the author is told (docs/TEXT-OWNER.md, rule 5): leaving asks exactly when the server hasn't confirmed something
// of the author's, "Saved" is said only when it is so, and Copy and Load forget nothing.
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { START_IMAGE, startImage } from '../scripts/lib/start-page.mjs';
import { CTRL, ONE, TITLE, TWO } from './text-owner-author.mjs';
import { both, ELSEWHERE } from './text-owner-saving.mjs';

/** @typedef {import('./text-owner-author.mjs').Author} Author */
/** @typedef {import('./text-owner-saving.mjs').Case} Case */
const MINE = `${ONE} Mine.`, page = (/** @type {string} */ words) => [TITLE, words, TWO];
/** One finished step, and the answer to its save. @param {Author} a
 * @param {import('./text-owner-servers.mjs').Answer} [answer] */
async function step(a, answer) {
  if (answer) a.server.answer(answer);
  await a.open('p1');
  await a.type(' Mine.');
  await a.press('Escape');
  await a.rest();
}
const theirs = (/** @type {Author} */ a) => a.server.elsewhere((section) => {
  section.blocks[2].text = 'From someone else.'; });
const undo = async (/** @type {Author} */ a) => {
  await a.pressOn(a.block('p2'), 1, 5);
  await a.press('z', CTRL);
  await a.rest();
};

/** The picture has the id it has on the page after a Reset. */
const PICTURE = { blocks: [{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'img', type: 'image', src: START_IMAGE, alt: 'A dark shape' }] };
const gotIn = async (/** @type {Author} */ a) => /^data:/.test(
  (await a.server.stored()).blocks.find((/** @type {any} */ block) => block.id === 'img').src);
/** Chooses a picture that takes a while to read. @param {Author} a */
async function reads(a) {
  const file = join(tmpdir(), `text-owner-${process.pid}-${performance.now()}.png`);
  writeFileSync(file, startImage().body);
  await a.evaluate(`(() => { const read = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (file) { setTimeout(() => read.call(this, file), 1500); }; })()`);
  await a.pressOn(`document.querySelector('[data-block-id=img] img')`);
  const { result } = await a.send('Runtime.evaluate',
    { expression: `document.querySelector('.inspector input[type=file]')` });
  if (!result.objectId) throw new Error('the panel has no place for a picture');
  await a.send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
  await sleep(300);
  // Chrome has the file open by now, and reads what it had.
  setTimeout(() => rmSync(file, { force: true }), 5000).unref();
  return await a.warns() ? [] : ['leaving does not ask'];
}

/** @type {Case[]} */
const TOLD = [
  ...both('Undo after someone else’s version', async (a) => {
    await theirs(a);
    await step(a);
    await undo(a);
    const why = await a.warns() ? ['leaving asks with nothing to lose'] : [];
    if (await a.saysSaved()) why.push('says that all is saved');
    const said = await a.said();
    if (!ELSEWHERE.test(said)) why.push('the word of it goes');
    return { why, said, page: await a.words() };
  }),
  ...both('Undo after a save that is refused, which is refused too', async (a) => {
    await step(a, { how: 422 });
    await undo(a);
    return { why: await a.honest(), said: await a.said() };
  }),
  ...both('Undo after a save that nobody confirmed', async (a) => {
    await step(a, { how: 'stored' });
    a.server.answer({ how: 'lost' });
    await undo(a);
    const why = await a.warns() ? [] : ['leaving does not ask'];
    if (await a.saysSaved()) why.push('says that all is saved');
    return { why, said: await a.said() };
  }),
  { name: 'a new edit after someone else’s version sends nothing', at: 'app', async run(a) {
    await theirs(a);
    await step(a);
    const sent = a.server.saves;
    await a.open('p1');
    await a.type(' Again.');
    await a.press('Escape');
    await sleep(1800);
    return { why: a.server.saves === sent ? [] : ['it is sent again'], sent: a.server.saves - sent };
  } },
  ...both('Layout numbers that are not applied', async (a) => {
    const why = [];
    await a.pressOn(a.block('p1'), 1, 5);
    await a.pressOn(`document.querySelector('[data-slot=agility-place-toggle] [data-slot=button]')`);
    for (const [value, name] of [['9', 'valid'], ['0', 'invalid']]) {
      await a.field('[data-slot=agility-place-inspector] input[name=row]');
      await a.press('a', CTRL);
      await a.type(value);
      if (!await a.warns()) why.push(`leaving does not ask, ${name}`);
      await a.press('Tab');
      // Tab may apply a number that can be used. Then it is asked about until it is stored.
      if (!await a.warns() && (await a.server.stored()).layout.frames.wide.places.p1.area[0] !== Number(value))
        why.push(`leaving does not ask, ${name} and left`);
    }
    if (await a.saysSaved(true)) why.push('says that all is saved');
    return { why };
  }),
  ...both('a text that is typed back to what it was', async (a) => {
    await a.open('p1');
    await a.type('ab');
    if (!await a.warns()) throw new Error('nothing was typed');
    await a.press('Backspace');
    await a.press('Backspace');
    await sleep(500);
    if ((await a.words())[1] !== ONE) throw new Error('it is not typed back');
    return { why: await a.warns() ? ['leaving asks with nothing to lose'] : [] };
  }),
  { name: 'Copy my edit takes a formatted paragraph', at: 'page', async run(a) {
    await theirs(a);
    await a.openForm('p1');
    await a.type(' Mine.');
    await a.applyForm();
    await a.rest();
    return { ...await copied(a, 'Mine.') };
  } },
  { name: 'Copy my edit takes a form that is open', at: 'page', async run(a) {
    await theirs(a);
    await step(a);
    await a.openForm('p1');
    await a.type(' And more.');
    return { ...await copied(a, 'And more.') };
  } },
  { name: 'Copy my edit takes a text that is open', at: 'page', async run(a) {
    await theirs(a);
    await step(a);
    await a.open('p2');
    await a.type(' And more.');
    return { ...await copied(a, 'And more.') };
  } },
  { name: 'Copy my edit takes a panel field that can’t be applied', at: 'page', async run(a) {
    await theirs(a);
    await step(a);
    await a.pressOn(a.block('h1'), 1, 5);
    await a.field('[data-slot=agility-block-inspector] [name=anchor]');
    await a.type('opening hours');
    return { ...await copied(a, 'opening hours') };
  } },
  { name: 'Load the newer version with words only in an open form', at: 'page', async run(a) {
    await theirs(a);
    await step(a);
    await undo(a);
    await a.openForm('p1');
    await a.type(' And more.');
    await a.evaluate(`document.querySelector('#load-newer button').click()`);
    await a.rest();
    const page = await a.words(), gone = page.includes('From someone else.');
    return { why: gone ? ['Load does not ask'] : [], page };
  } },
  { name: 'the arrow keys go from block to block on a locked page', at: 'app', async run(a) {
    await step(a);
    await a.pressOn(a.block('p1'), 1, 5);
    await a.evaluate(`document.querySelector('bp-agility').readOnly = true`);
    await a.press('Enter');
    await a.press('ArrowDown');
    const at = await a.evaluate(`document.activeElement.closest('[data-block-id]')?.dataset.blockId`);
    return { why: at === 'p2' ? [] : ['the keys are held'], at };
  } },
  ...both('the page can’t be drawn after a step', async (a) => {
    await a.open('p1');
    await a.type(' Mine.');
    await a.evaluate(`(() => { const make = document.createElement; let left = 1;
      document.createElement = function (name, ...rest) {
        if (left && name === 'div') { left--; throw new Error('It can’t be drawn.'); }
        return make.call(this, name, ...rest); }; })()`);
    await a.press('Escape');
    await sleep(2500);
    const stored = await a.stored(), said = await a.said();
    const why = stored.includes(MINE) ? [] : ['the step is not saved'];
    if (!/wrong|couldn.t|can.t|problem|reload/i.test(said)) why.push('the author is not told');
    if (!stored.includes(MINE) && await a.saysSaved()) why.push('says that all is saved');
    return { why, stored, said };
  }),
  { name: 'another block is chosen while a picture is being read', at: 'page', start: PICTURE, async run(a) {
    const why = await reads(a);
    await a.pressOn(a.block('p1'), 1, 5);
    const before = await a.told();
    await sleep(2200);
    const said = (await a.told()).filter((/** @type {string} */ line) => !before.includes(line));
    if (!await gotIn(a) && !said.length) why.push('the picture is dropped without a word');
    return { why, said };
  } },
  { name: 'the page is replaced while a picture is being read', at: 'page', start: PICTURE, async run(a) {
    const why = await reads(a);
    await a.reset();
    await sleep(300);
    // The page after a Reset has a picture with the same id. The author goes to it before the old one is read.
    await a.pressOn(`document.querySelector('[data-block-id=img] img')`);
    const before = await a.told();
    await sleep(2500);
    await a.rest();
    if (await gotIn(a)) why.push('the picture lands in the new page');
    const said = (await a.told()).filter((/** @type {string} */ line) => !before.includes(line));
    if (!said.length) why.push('the author is not told');
    return { why, said };
  } },
  { name: 'a button to words that can’t be edited here', at: 'app', start: {
    blocks: [{ id: 'h1', type: 'heading', level: 1, heading: TITLE, binding: { field: 'heroTitle' } },
      { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO }],
    fields: [{ name: 'heroTitle', title: 'Hero title', type: 'string' }], values: { heroTitle: TITLE },
  }, async run(a) {
    await step(a, { how: 422, body: { error: { code: 'validation_failed',
      findings: [{ path: '/values/heroTitle', code: 'string_too_long', params: { max: 5 } }] } } });
    const said = await a.said(), offered = await a.evaluate(`!!document.querySelector('#go-to-fix button')`);
    if (!/Hero title/.test(said)) throw new Error(`the page says nothing of the field: ${said}`);
    if (!offered) return { why: [], said };
    await a.pressOn(`document.querySelector('#go-to-fix button')`);
    await a.press('Enter');
    await sleep(200);
    return { why: await a.writing() ? [] : ['the button leads to words that can’t be edited'], said };
  } },
];

/** Copy my edit, and what is then on the clipboard. @param {Author} a @param {string} words */
async function copied(a, words) {
  await a.evaluate(`navigator.clipboard.writeText = async (text) => { window.copied = text; }`);
  await a.pressOn(`document.querySelector('#copy-edit button')`);
  await sleep(400);
  const text = await a.evaluate('window.copied ?? null');
  return { why: text?.includes(words) ? [] : ['words are left out'], text };
}

export const TOLD_CASES = [...TOLD];
