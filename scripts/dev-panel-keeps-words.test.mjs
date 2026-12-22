// What the shared text-owner cases don't show of the panel: that the author is told when kept words go, that they
// outlive a visit to another block with the same fields, that a field that can't be applied also holds the view, and
// that a new title comes to the canvas once the open text is closed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, CTRL, soon, TITLE } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const HEADING = `${PANEL} [name=heading]`, TARGET = `${PANEL} [name=anchor]`;
const COMPACT = `document.querySelector('[data-slot=agility-bar] ui-segmented-control-item[value=compact]')`;
const options = { skip: !findChrome(), timeout: 120000 };

/** @param {import('node:test').TestContext} t @param {object} [start] */
async function open(t, start) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', start);
  t.after(() => a.close());
  return a;
}

for (const choose of ['p2', 'h1']) {
  test(`the author is told when Undo changes the block that words are kept for, from ${choose}`, options, async (t) => {
    const a = await open(t);
    await a.pressOn(a.block('h1'), 1, 5);
    await a.field(HEADING);
    await a.type(' two');
    await a.press('Tab');
    await a.rest();
    await a.field(TARGET);
    await a.type('opening hours');
    await a.pressOn(a.block('p2'), 1, 5);
    await a.rest();
    assert.equal(await a.warns(), true, 'the words are kept, and leaving asks');
    if (choose === 'h1') {
      // Back at the block, the field can't be applied: Undo waits for the author to put it right.
      await a.pressOn(a.block('h1'), 1, 5);
      assert.equal(await a.holds('opening hours'), true, 'the words are there again');
      await a.press('z', CTRL);
      await a.react();
      assert.equal((await a.words())[0], `${TITLE} two`, 'nothing is undone');
      assert.equal(await a.evaluate(`document.activeElement.matches('${TARGET}')`), true, 'the caret is in the field');
      return;
    }
    await a.press('z', CTRL);
    await a.rest();
    assert.equal((await a.words())[0], TITLE);
    const told = (await a.told()).join('\n');
    assert.match(told, /is gone: Undo changed that block\./);
    assert.equal(await a.warns(), false, 'nothing is left to lose');
  });
}

/** Two blocks of each kind whose fields are shared: what can be applied in the first, and what can't.
 * @type {[string, any, any, string, string, string][]} */
const PAIRS = [
  ['heading', { type: 'heading', level: 2, heading: 'Oil' }, { heading: 'Wick' }, 'heading', 'anchor', 'opening hours'],
  ['action', { type: 'action', label: 'Oil', href: 'https://example.org/oil' }, { label: 'Wick' }, 'label', 'href',
    'not an address'],
  ['image', { type: 'image', src: 'https://example.org/oil.png', alt: 'Oil' }, { alt: 'Wick' }, 'alt', 'src',
    'not a picture'],
];
for (const [kind, block, other, good, bad, words] of PAIRS) {
  test(`words for one ${kind} that can’t be applied outlive a visit to another ${kind}`, options, async (t) => {
    const a = await open(t, { blocks: [{ id: 'one', ...block }, { id: 'two', ...block, ...other },
      { id: 'p1', type: 'paragraph', text: 'A drawer holds string.' }] });
    const choose = (/** @type {string} */ id) => a.pressOn(`document.querySelector('[data-block-id=${id}]')`, 1, 5);
    const at = (/** @type {string} */ name) => `${PANEL} div:not([hidden]) > ui-field [name=${name}], `
      + `${PANEL} div[data-block-type]:not([hidden]) [name=${name}]`;
    const stored = async (/** @type {string} */ name) => (await a.server.stored()).blocks[0][name];
    /** All that goes wrong, so that one fault doesn't hide the next. @type {string[]} */ const wrong = [];
    const must = (/** @type {boolean} */ ok, /** @type {string} */ what) => { if (!ok) wrong.push(what); };
    /** The words are there, with the reason in sight, and leaving asks. @param {string} when */
    const held = async (when) => {
      must(await a.evaluate(`document.querySelector('${at(bad)}').value`) === words, `the words are gone ${when}`);
      must(await a.evaluate(`(() => { const why = document.querySelector('${at(bad)}').closest('ui-field')
        .querySelector('ui-field-error'); return why.getClientRects().length > 0 && !!why.innerText.trim(); })()`),
      `the reason isn’t shown ${when}`);
      must(await a.warns(), `leaving doesn’t ask ${when}`);
    };
    await choose('one');
    await a.field(at(good));
    await a.type(' lamp');
    await a.press('Tab');
    await a.rest();
    assert.equal(await stored(good), 'Oil lamp');
    await a.field(at(bad));
    await a.press('a', CTRL);
    await a.type(words);
    for (const visit of ['the first time', 'the second time']) {
      await choose('two');
      await a.rest();
      assert.notEqual(await a.evaluate(`document.querySelector('${at(bad)}').value`), words, 'the other has its own');
      await choose('one');
      await a.react();
      await held(`back ${visit}`);
    }
    await a.pressOn(a.button('Undo'));
    await a.rest();
    must(await stored(good) === 'Oil lamp', 'Undo doesn’t wait');
    must(await a.evaluate(`document.activeElement === document.querySelector('${at(bad)}')`),
      'the caret isn’t in the field');
    await held('after Undo');
    await a.pressOn(COMPACT);
    await a.react();
    must(await a.view() === 'wide', 'Compact doesn’t wait');
    await held('after Compact');
    assert.deepEqual(wrong, []);

    // The author gives the words up. Then Undo has nothing to wait for, and nothing to tell of.
    await a.evaluate(`document.querySelector('${at(bad)}').focus()`);
    await a.press('Escape');
    await a.pressOn(a.button('Undo'));
    await a.rest();
    assert.equal(await stored(good), 'Oil');
    assert.doesNotMatch((await a.told()).join('\n'), /is gone/, 'the author took them away');
  });
}

test('a field that is drawn away while the author is in it holds the layout no longer', options, async (t) => {
  const a = await open(t);
  await a.pressOn(a.block('h1'), 1, 5);
  await a.field(HEADING);
  await a.resize(700);
  await a.react();
  assert.equal(await a.view(), 'wide', 'it waits for the field');
  await a.evaluate(`document.addEventListener('focusout', (event) => event.stopImmediatePropagation(), true),
    document.activeElement.remove()`);
  assert.ok(await soon(async () => await a.view() === 'compact'), 'then it follows');
});

test('the view stays while a panel field can’t be applied', options, async (t) => {
  const a = await open(t);
  await a.pressOn(a.block('h1'), 1, 5);
  await a.field(TARGET);
  await a.type('opening hours');
  await a.pressOn(COMPACT);
  await a.react();
  assert.equal(await a.view(), 'wide');
  assert.equal(await a.evaluate(`${COMPACT}.getAttribute('aria-checked')`), 'false', 'nor does Compact look chosen');
  assert.equal(await a.holds('opening hours'), true);
  await a.press('a', CTRL);
  await a.press('Delete');
  await a.pressOn(COMPACT);
  assert.ok(await soon(async () => await a.view() === 'compact'), 'an emptied field holds nothing');
});

test('a field’s new title comes to the canvas once the open text is closed', options, async (t) => {
  const a = await open(t, { fields: [{ name: 'summary', title: 'Summary', type: 'string' }],
    blocks: [{ id: 'h1', type: 'heading', level: 1, heading: TITLE }, { id: 'p1', type: 'paragraph', text: 'One.' },
      { id: 'p2', type: 'paragraph', binding: { field: 'summary' } }] });
  const filled = () => a.evaluate(`document.querySelector('[data-block-id=p2]').title`);
  assert.match(await filled(), /Summary/);
  a.hold({ change: (draft) => { draft.fields[0].title = 'Short text'; } });
  await a.open('p1');
  await a.type('\nOil\n');
  await a.sent();
  await a.type('Wi');
  await a.answered();
  assert.equal(await a.writing(), true);
  assert.match(await filled(), /Summary/, 'it waits');
  await a.type('ck');
  await a.press('Escape');
  assert.ok(await soon(async () => /Short text/.test(await filled())), 'then it is there');
});
