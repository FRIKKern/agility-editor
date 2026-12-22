// What the shared text-owner cases don't show of a box that is open on the canvas: italic and a link that isn't
// applied, the selection, an app's own box, a scroll bar that comes near 768 px, words that can't be put in the page,
// a press that is held, and another page in the place of the one the words belong to.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, CTRL, ONE, soon, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR, skip = !findChrome();
const FORM = '[aria-label="Edit paragraph"][role=group]', EDITOR = `document.querySelector('bp-agility')`;
const WORDS = `document.querySelector('${FORM} textarea')`, LINK = `document.querySelector('${FORM} input')`;

/** @param {import('node:test').TestContext} t @param {object} [start] */
async function open(t, start) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', start);
  t.after(() => a.close());
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await mkdir(DIR, { recursive: true });
    const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const select = (/** @type {number} */ from, /** @type {number} */ to) =>
    a.evaluate(`${WORDS}.setSelectionRange(${from}, ${to})`);
  const at = () => a.evaluate(`(() => { const box = ${WORDS};
    return [box?.selectionStart, box?.selectionEnd, document.activeElement === box]; })()`);
  const runs = async () => (await a.server.stored()).blocks[1].content?.blocks[0].content;
  return { ...a, shot, select, at, runs };
}

test('italic, an unapplied link and the selection stay through a new window size', { skip, timeout: 120000 },
  async (t) => {
    const a = await open(t);
    await a.openForm('p1');
    await a.select(4, 8);
    await a.pressOn(a.button('Italic'));
    assert.deepEqual(await a.at(), [4, 8, true], 'the press leaves the caret and the selection in the words');
    await a.evaluate(`${LINK}.focus()`);
    await a.type('https://example.org/');
    await a.evaluate(`window.form = document.querySelector('${FORM}'), ${WORDS}.focus()`);
    await a.select(9, 15);
    const wide = await a.view();
    for (const width of [700, 390, 800, 600]) {
      await a.resize(width);
      await a.react(300);
      assert.equal(await a.evaluate(`document.querySelector('${FORM}') === form`), true, `the same form at ${width}`);
      assert.deepEqual(await a.at(), [9, 15, true], `the selection at ${width}`);
      assert.equal(await a.view(), wide, `the layout waits at ${width}`);
      if (width === 390) await a.shot('form-kept-390');
    }
    assert.equal(await a.evaluate(`${LINK}.value`), 'https://example.org/');
    assert.equal(await a.evaluate(`document.querySelector('[data-block-id=p1] em')?.textContent`), 'lamp');
    assert.equal(await a.warns(), true, 'leaving asks');
    await a.pressOn(a.button('Apply link'));
    await a.applyForm();
    assert.ok(await soon(async () => await a.view() === 'compact'), 'the layout follows once the form is closed');
    await a.rest();
    const runs = await a.runs();
    assert.equal(runs.map((/** @type {any} */ run) => run.text).join(''), ONE);
    const marked = (/** @type {string} */ text, /** @type {string} */ mark) => assert.ok(runs.some(
      (/** @type {any} */ run) => run.text === text && JSON.stringify(run).includes(mark)), JSON.stringify(runs));
    marked('lamp', 'italic');
    marked('stands', 'example.org');
    await a.pressOn(a.button('Undo'));
    await a.rest();
    assert.equal((await a.server.stored()).blocks[1].text, ONE, 'one Undo takes all of it back');
    assert.equal(await a.evaluate(`${a.button('Undo')}.hasAttribute('data-disabled')`), true, 'it was one step');
  });

test('an address that isn’t applied goes to the words it was typed for, or stays', { skip, timeout: 120000 },
  async (t) => {
    const a = await open(t);
    await a.openForm('p1');
    await a.select(4, 8);
    await a.evaluate(`${LINK}.focus()`);
    await a.type('https://example.org/');
    await a.pressOn(a.block('p2'), 1, 5);
    await a.rest();
    assert.equal(await a.evaluate(`document.querySelector('[data-block-id=p1] a')?.textContent`), 'lamp');
    assert.ok((await a.runs()).some((/** @type {any} */ run) => run.text === 'lamp'
      && JSON.stringify(run).includes('example.org')), 'and it is saved');
    await a.openForm('p2');
    await a.evaluate(`${LINK}.focus()`);
    await a.type('https://example.org/');
    await a.pressOn(a.button('Undo'));
    await a.react();
    assert.equal(await a.evaluate(`document.activeElement === ${LINK}`), true, 'no words were chosen for it');
    assert.ok((await a.told()).some((/** @type {string} */ line) => /Select words/.test(line)), 'it says why');
    assert.equal(await a.evaluate(`!!document.querySelector('[data-block-id=p1] a')`), true, 'nothing is undone');
  });

test('the layout waits for an app’s own box, and when a scroll bar comes near 768 px', { skip, timeout: 120000 },
  async (t) => {
    const a = await open(t, { width: 780 });
    const wide = await a.view();
    assert.equal(wide, 'wide');
    await a.evaluate(`document.querySelector('[data-block-id=p2]').append(Object.assign(document.createElement('div'),
      { id: 'own' })), own.setAttribute('data-agility-unsaved', 'false')`);
    // Chrome runs here without scroll bars, so the page gives up the room of one.
    await a.evaluate(`document.body.style.marginInlineEnd = '15px'`);
    await a.react(300);
    assert.ok(await a.evaluate(`document.querySelector('bp-agility').clientWidth < 768`), 'it takes its room');
    assert.equal(await a.view(), wide, 'it waits for the app’s box');
    await a.evaluate('own.remove()');
    assert.ok(await soon(async () => await a.view() === 'compact'), 'and follows when that is gone');
  });

test('words that can’t be put in the page stay, and everything else goes on', { skip, timeout: 120000 },
  async (t) => {
    const a = await open(t);
    await a.openForm('p1');
    await a.press('a', CTRL);
    await a.press('Delete');
    await a.pressOn(a.block('p2'), 1, 5);
    await a.react();
    const { form } = await a.seen();
    assert.equal(form, '', 'the empty form stays');
    assert.deepEqual(await a.evaluate(`${EDITOR}.selected`), ['p2'], 'the other block is chosen');
    assert.ok((await a.told()).some((/** @type {string} */ line) => /Enter paragraph text/.test(line)), 'it says why');
    assert.equal(await a.warns(), true, 'leaving asks');
    // The canvas is drawn anew, and the form with it.
    await a.open('p2');
    await a.type(' More.');
    await a.press('Escape');
    await a.rest();
    assert.equal((await a.seen()).form, '', 'it is still in its paragraph');
    assert.equal(await a.evaluate(`!!document.querySelector('[data-block-id=p1] ${FORM}')`), true);
    // Undo waits for it, and gives the caret back to it.
    await a.pressOn(a.button('Undo'));
    await a.rest();
    assert.equal((await a.stored())[2], `${TWO} More.`, 'nothing is taken back');
    assert.equal((await a.at())[2], true, 'the caret is where the author must go on');
    await a.type('Again.');
    await a.pressOn(a.block('h1'), 1, 5);
    const { why } = await a.ends([TITLE, 'Again.', `${TWO} More.`]);
    assert.deepEqual(why, []);
  });

test('the form waits for a press on the canvas to end, and gives its words to no other page', { skip, timeout: 120000 },
  async (t) => {
    const a = await open(t);
    await a.openForm('p1');
    await a.type(' More');
    const spot = await a.evaluate(`(() => { const r = ${a.block('p2')}.getBoundingClientRect();
      return { x: r.left + 5, y: r.top + 5 }; })()`);
    const mouse = (/** @type {string} */ type) =>
      a.send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
    await mouse('mousePressed');
    await a.react(300);
    assert.equal((await a.seen()).form, `${ONE} More`, 'nothing moves under the press');
    await mouse('mouseReleased');
    await a.rest();
    assert.equal((await a.seen()).form, null);
    assert.equal((await a.stored())[1], `${ONE} More`);

    await a.openForm('p2');
    await a.type(' Old page');
    await a.evaluate(`(() => { const page = ${EDITOR}.section; page.blocks[2].text = 'Another page';
      ${EDITOR}.section = page; })()`);
    await a.react();
    assert.equal((await a.seen()).form, null, 'the form goes with its page');
    assert.equal((await a.words())[2], 'Another page');
  });
