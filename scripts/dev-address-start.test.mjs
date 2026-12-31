// An author types "market.example/map" as an address: the box puts https:// in front, says so, and stores it. Real keys
// and presses in Chrome, in the three boxes that take an address: a button, a picture and a link in a paragraph. An
// email address gets mailto: in the two that take a link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openEditor } from '../test-support/details.mjs';
import { pressInView } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/dev-editor-tab.mjs';
import { LINK_START_ERROR } from '../src/core/block-content.js';
import { findChrome } from './lib/chrome.mjs';
import { APPLY, EDITOR, keyboard, MOD, PAINT, PANEL } from './lib/keyboard-journey.mjs';

const TYPED = 'market.example/map', ADDRESS = 'https://market.example/map';
const MAIL_TYPED = 'kontakt@firma.no', MAIL = 'mailto:kontakt@firma.no';
const HREF = `${PANEL} [data-block-type=action] textarea[name=href]`;
const SRC = `${PANEL} [data-block-type=figure] input[name=src]`;
const FORM = 'bp-agility [role=group][aria-label="Edit paragraph"]', LINK = `${FORM} input[type=url]`;
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const block = (/** @type {string} */ id) => `${EDITOR}.section.blocks.find((b) => b.id === '${id}')`;
const skip = !findChrome();

/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme */
async function open(t, width, scheme) {
  const tab = await openEditor(t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR);
  const { evaluate, send, click } = tab, { press, type } = keyboard(send);
  await send('Emulation.setDeviceMetricsOverride',
    { width, height: width < 600 ? 844 : 900, deviceScaleFactor: 1, mobile: false });
  const see = async (/** @type {string} */ selector) => {
    await evaluate(`${q(selector)}.scrollIntoView({ block: 'center' }); ${PAINT}`);
  };
  return {
    ...tab, press, see,
    hit: async (/** @type {string} */ selector) => { await see(selector); await click(selector); },
    /** Selects a block and types over what a box holds. */
    fill: async (/** @type {string} */ id, /** @type {string} */ selector, /** @type {string} */ words) => {
      if (id) await evaluate(`${EDITOR}.focusBlock('${id}')`);
      await see(selector);
      await evaluate(`${q(selector)}.focus()`);
      await press('a', MOD);
      await type(words);
      assert.equal(await evaluate(`${q(selector)}.value`), words, 'nothing changes while typing');
    },
    /** What the box holds, and the note and the error that show under it. */
    box: (/** @type {string} */ selector) => evaluate(`(() => {
      const box = ${q(selector)}, field = box.closest('ui-field') ?? box.closest('[role=group]');
      const shown = (part) => { const n = field.querySelector(part); return n && !n.hidden ? n.textContent : ''; };
      return [box.value, shown('[data-slot=agility-address-note]'), shown('[data-slot=field-error]')];
    })()`),
    /** The words of every status in the accessibility tree. */
    heard: async () => {
      const { nodes } = await send('Accessibility.getFullAXTree');
      const byId = new Map(nodes.map((node) => [node.nodeId, node]));
      const words = (node) => node.role?.value === 'StaticText' ? node.name?.value ?? ''
        : (node.childIds ?? []).map((id) => words(byId.get(id) ?? {})).join('');
      return nodes.filter((node) => node.role?.value === 'status').map(words);
    },
  };
}
const added = (/** @type {string} */ address) => `Added https:// to the start: ${address}`;
const ADDED_MAIL = `Added mailto: to the start: ${MAIL}`;

const width = 390;
const scheme = 'light';

test('leaving by Tab, Apply or another block stores it; one Undo takes back the whole change', {
  skip, timeout: 90000,
}, async (t) => {
  const { evaluate, fill, press, hit, box, heard } = await open(t, 1440, 'light');
  const before = await evaluate(`${block('a1')}.href`);
  /** @type {[string, () => Promise<unknown>][]} */
  const ways = [
    ['Tab', () => press('Tab')],
    ['Apply', () => hit(APPLY)],
    ['another block', () => hit('bp-agility [data-block-id=h1]')],
  ];
  for (const [name, leave] of ways) {
    await fill('a1', HREF, TYPED);
    await leave();
    assert.equal(await evaluate(`${block('a1')}.href`), ADDRESS, name);
    if (name !== 'another block') {
      await until(async () => (await box(HREF))[1], `the note after ${name}`);
      assert.deepEqual(await box(HREF), [ADDRESS, added(ADDRESS), ''], name);
      assert.ok((await heard()).includes(added(ADDRESS)), 'a screen reader has the words');
    }
    if (name === 'Apply') assert.equal(await evaluate(`document.activeElement === ${q(HREF)}`), true, 'focus stays');
    await evaluate(`${EDITOR}.focusBlock('a1')`);
    await press('z', MOD);
    assert.equal(await evaluate(`${block('a1')}.href`), before, `${name}: one Undo`);
    await evaluate(`${EDITOR}.focusBlock('a1')`); // Undo selects the block that was selected then
    assert.deepEqual(await box(HREF), [before, '', ''], `${name}: the box after Undo`);
  }
  // An email address, typed and left.
  await fill('a1', HREF, MAIL_TYPED);
  await press('Tab');
  assert.equal(await evaluate(`${block('a1')}.href`), MAIL);
  await until(async () => (await box(HREF))[1], 'the note about the email address');
  assert.deepEqual(await box(HREF), [MAIL, ADDED_MAIL, '']);
  assert.ok((await heard()).includes(ADDED_MAIL));
  // Undo inside the box is the browser's own, and never leaves half a change stored.
  await fill('a1', HREF, TYPED);
  await press('Enter');
  await press('z', MOD);
  t.diagnostic(`the box after Undo pressed in it: ${JSON.stringify(await box(HREF))}`);
  assert.equal(await evaluate(`${block('a1')}.href`), ADDRESS);
});

test('what does not look like a web address is answered as before', { skip, timeout: 90000 }, async (t) => {
  const { evaluate, fill, press, box, shot, see } = await open(t, 1440, 'light');
  const before = await evaluate(`${block('a1')}.href`);
  for (const words of ['map', 'about.html', '../x', 'a b.example', 'user:pass@market.example',
    'javascript:alert(1)']) {
    await fill('a1', HREF, words);
    await press('Enter');
    assert.deepEqual(await box(HREF), [words, '', LINK_START_ERROR], words);
    assert.equal(await evaluate(`${block('a1')}.href`), before, words);
    if (words === 'about.html') { await see(HREF); await shot('refused'); }
    await press('Escape');
  }
});

test('a picture and a link in a paragraph follow the same rule', { skip, timeout: 60000 }, async (t) => {
  const { evaluate, send, fill, press, hit, box, shot, heard } = await open(t, 1440, 'light');
  const shape = 'https://market.example/shape.png';
  await fill('img', SRC, 'market.example/shape.png');
  await press('Enter');
  await shot('picture');
  assert.deepEqual((await box(SRC)).slice(0, 2), [shape, added(shape)]);
  assert.equal(await evaluate(`${block('img')}.src`), shape);

  // A save that ends brings the chosen block back into view, and the button below the page goes out of the window.
  await until(() => evaluate(`!${EDITOR}.hasAttribute('draft-saving')`), 'the save');
  await evaluate(`${EDITOR}.focusBlock('p1')`);
  // The picture is still being fetched: the button may move until then.
  await pressInView({ evaluate, send }, 'ui-button[aria-label="Edit paragraph"] [data-slot=button]');
  await until(() => evaluate(`!!${q(LINK)}`), 'the paragraph’s own editor');
  await fill('', LINK, TYPED);
  await evaluate(`${q(`${FORM} textarea`)}.setSelectionRange(0, 5)`);
  await hit(`${FORM} ui-button[aria-label="Apply link"] [data-slot=button]`);
  await until(async () => (await box(LINK))[1], 'the note under the paragraph’s address');
  await shot('paragraph');
  assert.deepEqual((await box(LINK)).slice(0, 2), [ADDRESS, added(ADDRESS)]);
  assert.ok((await heard()).includes(added(ADDRESS)));
  await fill('', LINK, MAIL_TYPED);
  await evaluate(`${q(`${FORM} textarea`)}.setSelectionRange(6, 9)`);
  await hit(`${FORM} ui-button[aria-label="Apply link"] [data-slot=button]`);
  await until(async () => (await box(LINK))[1], 'the note about the paragraph’s email address');
  assert.deepEqual((await box(LINK)).slice(0, 2), [MAIL, ADDED_MAIL]);
  await hit(`${FORM} ui-button[aria-label="Apply paragraph"] [data-slot=button]`);
  assert.ok(JSON.stringify(await evaluate(block('p1'))).includes(JSON.stringify(ADDRESS)));
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('bp-agility [data-block-id=p1] a')]
    .map((a) => a.getAttribute('href')).slice(0, 2)`), [ADDRESS, MAIL]);
});
