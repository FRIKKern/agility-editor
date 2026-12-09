import { deepEqual, doesNotThrow, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceParity, surfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {object[]} blocks @param {object} [extra] */
const page = (blocks, extra = {}) => ({ id: 'story', type: 'section', blocks, ...extra });
const CLEAN = page([
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
]);
// A data: image and an #anchor with no target drop out of the email; a 79-cell block id cannot fit 80 columns.
const LONG = 'n'.repeat(79);
const DIFFERENT = page([
  ...CLEAN.blocks,
  { id: 'img', type: 'figure', src: 'data:image/png;base64,AAAA', alt: 'A square' },
  { id: 'a1', type: 'action', label: 'Back up', href: '#nowhere' },
  { id: LONG, type: 'paragraph', text: 'A note.' },
]);

function setup() {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface">${['web', 'email', 'tui'].map((value) =>
    `<ui-segmented-control-item value="${value}">${value}</ui-segmented-control-item>`).join('')}
    </ui-segmented-control><p data-slot="agility-surface-status"></p></div></nav>
    ${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}" hidden><h2>${id}</h2><p role="status"></p></section>`).join('')}`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const region = (/** @type {string} */ id) => ({ region: $(`#${id}`) });
  /** @type {string[]} */ const shown = [];
  const parity = mountSurfaceParity($('[data-slot=agility-surface-bar]'),
    { email: region('mail-preview'), tui: region('tui-preview') }, (id) => shown.push(id));
  const differences = (/** @type {string} */ id) => [...document.querySelectorAll(`#${id} li`)].map((li) => ({
    text: li.querySelector('span').textContent,
    button: li.querySelector('ui-button')?.getAttribute('aria-label') ?? null,
  }));
  const status = (/** @type {string} */ key) => ({
    text: $(`[data-surface=${key}]`).textContent, state: $(`[data-surface=${key}]`).dataset.parity,
  });
  return { document, $, parity, shown, differences, status };
}

test('a clean page matches Email and Terminal; a page with known differences names them by block', () => {
  deepEqual(surfaceParity(CLEAN), { email: { state: 'matches', differences: [] },
    tui: { state: 'matches', differences: [] } });
  const { email, tui } = surfaceParity(DIFFERENT);
  equal(email.state, 'differs');
  deepEqual(email.differences.map(({ blockId }) => blockId), ['img', 'a1']);
  deepEqual(tui, { state: 'differs',
    differences: [{ blockId: LONG, message: 'Does not fit an 80-column terminal.' }] });
  deepEqual(surfaceParity({ ...CLEAN, layout: { mode: 'place' } }).email.differences,
    [{ message: 'Web placement becomes a single-column stack' }], 'a difference may belong to no block');
});

test('nothing to compare is "not checked yet", and a check that throws marks only its surface', () => {
  for (const nothing of [null, undefined, 'page', { type: 'section' }, page([])]) {
    equal(surfaceParity(nothing).tui.state, 'unchecked');
  }
  deepEqual(surfaceParity(null).email, { state: 'unchecked', differences: [] });
  const hostile = page([{ id: 'x', type: 'paragraph', get text() { throw new Error('boom'); } }]);
  doesNotThrow(() => surfaceParity(hostile));
  // The Email preview reports its own build error as a finding, as its panel does; the Terminal check throws.
  deepEqual(surfaceParity(hostile), { tui: { state: 'failed', differences: [] },
    email: { state: 'differs', differences: [{ message: 'expected enumerable data properties' }] } });
});

test('each surface item is described by its status, which sits next to the switch and is polite', () => {
  const { $, parity, status } = setup();
  const line = $('[data-slot=agility-surface-parity]');
  deepEqual([line.previousElementSibling.localName, line.getAttribute('aria-live'),
    line.getAttribute('aria-atomic')], ['ui-segmented-control', 'polite', 'true']);
  equal(line.textContent, 'Email · not checked yet; Terminal · not checked yet');
  parity.sync(CLEAN);
  equal(line.textContent, 'Email · matches; Terminal · matches');
  parity.sync(DIFFERENT);
  deepEqual([status('email'), status('tui')], [{ text: 'Email · 2 differences', state: 'differs' },
    { text: 'Terminal · 1 difference', state: 'differs' }]);
  equal($('[value=web]').hasAttribute('aria-describedby'), false, 'Web is the source');
  for (const [key, text] of [['email', '2 differences'], ['tui', '1 difference']]) {
    const described = $(`[value=${key}]`).getAttribute('aria-describedby');
    equal($(`#${described}`).textContent, text);
  }
});

test('each preview region lists its differences first, with a way to show the block on the canvas', () => {
  const { $, parity, shown, differences } = setup();
  parity.sync(DIFFERENT);
  const box = $('#mail-preview [data-slot=agility-surface-differences]');
  deepEqual([box.previousElementSibling.getAttribute('role'), box.getAttribute('aria-labelledby'),
    $('#mail-preview-differences').textContent, box.querySelector('p').textContent],
  ['status', 'mail-preview-differences', 'Differences from Web',
    '2 differences between the saved Web page and Email.']);
  deepEqual(differences('mail-preview'), [
    { text: 'Block img: the URL is outside the allowed mail URL schemes',
      button: 'Show block img on the Web canvas' },
    { text: 'Block a1: This link has no anchor target', button: 'Show block a1 on the Web canvas' },
  ]);
  deepEqual(differences('tui-preview'), [{ text: `Block ${LONG}: Does not fit an 80-column terminal.`,
    button: `Show block ${LONG} on the Web canvas` }]);
  $('#mail-preview li:nth-child(2) [data-slot=button]').click();
  deepEqual(shown, ['a1']);
  parity.sync(CLEAN);
  deepEqual([differences('tui-preview'), $('#tui-preview ul').hidden,
    $('#tui-preview [data-slot=agility-surface-differences] p').textContent],
  [[], true, 'No differences: the saved page translates 1:1 to Terminal.']);
});

test('a button from an older save is inert, and a repeated block id gets no button', () => {
  const { $, parity, shown, differences } = setup();
  parity.sync(DIFFERENT);
  const stale = $('#mail-preview li [data-slot=button]');
  parity.sync(DIFFERENT);
  stale.click();
  deepEqual(shown, []);
  const twice = page([...DIFFERENT.blocks.slice(0, 2), DIFFERENT.blocks[2], { ...DIFFERENT.blocks[2] }]);
  parity.sync(twice);
  equal(differences('mail-preview').every(({ button }) => button === null), true);
});

test('only saved sections count: later edits to the object handed over change nothing', () => {
  const { parity, status } = setup();
  const draft = structuredClone(CLEAN);
  parity.sync(draft);
  draft.blocks.push(structuredClone(DIFFERENT.blocks[2]));
  equal(status('email').text, 'Email · matches');
  parity.sync(draft);
  equal(status('email').text, 'Email · 1 difference');
});

test('a section that cannot be copied says it could not check, never throws, and recovers', () => {
  const { parity, status, differences } = setup();
  parity.sync(DIFFERENT);
  doesNotThrow(() => parity.sync({ ...CLEAN, read() {} }));
  deepEqual([status('email'), status('tui')], [{ text: 'Email · could not check', state: 'failed' },
    { text: 'Terminal · could not check', state: 'failed' }]);
  deepEqual(differences('mail-preview'), [], 'no stale differences stay behind');
  parity.sync(CLEAN);
  equal(status('tui').text, 'Terminal · matches');
});
