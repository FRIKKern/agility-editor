import { deepEqual, doesNotThrow, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {object[]} blocks @param {object} [extra] */
const page = (blocks, extra = {}) => ({ id: 'story', type: 'section', blocks, ...extra });
const CLEAN = page([
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
]);
// A data: image and a /path link drop out of the email; the terminal draws the image as a text stand-in
// and cannot fit an 80-cell field badge in 80 columns. A block id is never drawn, so it never fails to fit.
const LONG = 'note';
// The canvas names the bound note by its fallback words.
const NOTE = 'A note.';
const DESCRIBED = 'Image shown as its description: an email cannot carry an image saved inside the page. '
  + 'Give the image a web address to show it.';
const DIFFERENT = page([
  ...CLEAN.blocks,
  { id: 'img', type: 'figure', src: 'data:image/png;base64,AAAA', alt: 'A square' },
  { id: 'a1', type: 'action', label: 'Back up', href: '/back' },
  { id: LONG, type: 'paragraph', binding: { field: 'n'.repeat(72), fallback: 'A note.' } },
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
  const proofNote = document.createElement('div');
  const mounted = mountSurfaceParity($('[data-slot=agility-surface-bar]'),
    { email: region('mail-preview'), tui: region('tui-preview') }, (id) => shown.push(id), proofNote);
  // Each save is compared once the page is idle; these tests wait for it.
  const parity = { ...mounted, sync: async (/** @type {unknown} */ saved) => {
    mounted.sync(saved);
    await mounted.settled();
  } };
  const differences = (/** @type {string} */ id) => [...document.querySelectorAll(`#${id} li`)].map((li) => ({
    text: li.querySelector(':scope > span')?.textContent ?? null,
    button: li.querySelector('ui-button')?.getAttribute('aria-label') ?? null,
  }));
  const status = (/** @type {string} */ key) => ({
    text: $(`[data-surface=${key}]`).textContent, state: $(`[data-surface=${key}]`).dataset.parity,
  });
  return { document, $, parity, mounted, shown, differences, status, proofNote };
}

const STAND_IN = 'Shown as a text stand-in.';

test('each surface item is described by its status, which sits next to the switch and is polite', async () => {
  const { $, parity, status, proofNote } = setup();
  const line = $('[data-slot=agility-surface-parity]');
  deepEqual([line.previousElementSibling.localName, line.getAttribute('aria-live'),
    line.getAttribute('aria-atomic')], ['ui-segmented-control', 'polite', 'true']);
  equal(line.textContent, 'Email · not checked yet; Terminal · not checked yet');
  await parity.sync(CLEAN);
  equal(line.textContent, 'Email · no differences found; Terminal · no differences found at 80 characters');
  equal(proofNote.textContent, '');
  await parity.sync(DIFFERENT);
  deepEqual([status('email'), status('tui')], [{ text: 'Email · 2 differences', state: 'differs' },
    { text: 'Terminal · 2 differences at 80 characters', state: 'differs' }]);
  equal($('[value=web]').hasAttribute('aria-describedby'), false, 'Web is the source');
  for (const [key, text] of [['email', '2 differences'], ['tui', '2 differences at 80 characters']]) {
    const described = $(`[value=${key}]`).getAttribute('aria-describedby');
    equal($(`#${described}`).textContent, text);
  }
});

test('a save is compared once the page is idle, never during the save, and the latest save wins', async () => {
  const { $, mounted, status } = setup();
  const line = $('[data-slot=agility-surface-parity]');
  mounted.sync(DIFFERENT);
  deepEqual([status('tui').text, line.getAttribute('aria-busy')], ['Terminal · not checked yet', 'true'],
    'the save returns before the email HTML or the terminal frame is built; the line is busy, so nothing is read');
  await mounted.settled();
  deepEqual([status('tui').text, line.hasAttribute('aria-busy')], ['Terminal · 2 differences at 80 characters', false]);
  mounted.sync(DIFFERENT);
  mounted.sync(CLEAN);
  await mounted.settled();
  deepEqual([status('email').text, status('tui').text, line.hasAttribute('aria-busy')],
    ['Email · no differences found', 'Terminal · no differences found at 80 characters', false]);
});

test('the Terminal region lists its differences, each with a way to show the block on the canvas', async () => {
  const { $, parity, shown, differences } = setup();
  await parity.sync(DIFFERENT);
  const box = $('#tui-preview [data-slot=agility-surface-differences]');
  deepEqual([box.previousElementSibling.getAttribute('role'), box.getAttribute('aria-labelledby'),
    $('#tui-preview-differences').textContent, box.querySelector('p').textContent,
    box.querySelector('ul').getAttribute('aria-labelledby')],
  ['status', 'tui-preview-differences', 'Differences from Web',
    '2 differences between the saved Web page and Terminal at 80 characters.', 'tui-preview-differences']);
  deepEqual(differences('tui-preview'), [
    { text: `A square — ${STAND_IN}`, button: 'Show A square on the Web canvas' },
    { text: `${NOTE} — Does not fit at 80 characters.`, button: `Show ${NOTE} on the Web canvas` },
  ]);
  $('#tui-preview li:nth-child(2) [data-slot=button]').click();
  deepEqual(shown, [LONG]);
  await parity.sync(CLEAN);
  deepEqual([differences('tui-preview'), $('#tui-preview ul').hidden,
    $('#tui-preview [data-slot=agility-surface-differences] p').textContent],
  [[], true, 'No differences found by the Terminal checks at 80 characters.']);
});

test('the Email region lists each difference beside its button and points on to Client support', async () => {
  const { $, parity, shown, differences } = setup();
  await parity.sync({ ...DIFFERENT, layout: { mode: 'place' } });
  const box = $('#mail-preview [data-slot=agility-surface-differences]');
  deepEqual([box.querySelector('p').textContent, box.querySelector('ul').getAttribute('aria-labelledby')],
    ['2 differences between the saved Web page and Email. Mail apps are checked under Client support.',
      'mail-preview-differences']);
  deepEqual(differences('mail-preview'), [
    { text: `A square — ${DESCRIBED}`, button: 'Show A square on the Web canvas' },
    { text: 'Back up — Action “Back up” links to /back, which only works on the website. Sent as plain text.',
      button: 'Show Back up on the Web canvas' }]);
  deepEqual([...box.querySelectorAll('li [data-slot=button]')].map((node) => node.textContent),
    ['Show A square', 'Show Back up'], 'the visible labels name the blocks');
  $('#mail-preview li:nth-child(2) [data-slot=button]').click();
  deepEqual(shown, ['a1']);
  await parity.sync({ ...CLEAN, layout: { mode: 'place' } });
  deepEqual([differences('mail-preview'), $('#mail-preview ul').hidden, box.querySelector('p').textContent],
    [[], true, 'No differences found by the Email checks. Mail apps are checked under Client support.']);
});

test('difference buttons are disabled while a save is pending and fresh buttons work after it settles', async () => {
  const { document, parity, mounted, shown } = setup();
  await parity.sync(DIFFERENT);
  const buttons = () => [...document.querySelectorAll('[data-slot=agility-surface-differences] ui-button')];
  const disabled = (/** @type {Element[]} */ rows) => rows.map((button) =>
    [button.hasAttribute('disabled'), button.firstElementChild.hasAttribute('data-disabled')]);
  const stale = buttons();
  deepEqual(disabled(stale), Array(4).fill([false, false]));
  mounted.sync(DIFFERENT);
  equal(mounted.line.getAttribute('aria-busy'), 'true');
  deepEqual(buttons(), stale, 'the previous rows stay visible while the save is pending');
  deepEqual(disabled(stale), Array(4).fill([true, true]));
  for (const button of stale) button.firstElementChild.click();
  deepEqual(shown, []);
  await mounted.settled();
  equal(mounted.line.hasAttribute('aria-busy'), false);
  const fresh = buttons();
  deepEqual(disabled(fresh), Array(4).fill([false, false]));
  stale[0].firstElementChild.click();
  fresh[0].firstElementChild.click();
  deepEqual(shown, ['img'], 'only the fresh button opens the block on the canvas');
});

test('a repeated block id gets no button', async () => {
  const { parity, differences } = setup();
  const twice = page([...DIFFERENT.blocks.slice(0, 2), DIFFERENT.blocks[2], { ...DIFFERENT.blocks[2] }]);
  await parity.sync(twice);
  equal(differences('mail-preview').every(({ button }) => button === null), true);
  equal(differences('tui-preview').every(({ button }) => button === null), true);
});

test('only saved sections count: later edits to the object handed over change nothing', async () => {
  const { parity, mounted, status, proofNote } = setup();
  const draft = structuredClone(CLEAN);
  mounted.sync(draft);
  draft.blocks.push(structuredClone(DIFFERENT.blocks[2]));
  await mounted.settled();
  equal(status('email').text, 'Email · no differences found', 'an edit before the idle compare does not count');
  await parity.sync(draft);
  equal(status('email').text, 'Email · 1 difference');
  await parity.sync(page([...CLEAN.blocks, ...DIFFERENT.blocks.slice(3)]));
  mounted.setTerminalWidth(120);
  await mounted.settled();
  equal(proofNote.textContent, 'Email shows 1 difference.\nThis doesn’t block publishing. See the Email preview.');
});

test('a section that cannot be copied says it could not check, never throws, and recovers', async () => {
  const { parity, mounted, status, differences } = setup();
  await parity.sync(DIFFERENT);
  mounted.sync(CLEAN);
  doesNotThrow(() => mounted.sync({ ...CLEAN, read() {} }));
  await mounted.settled();
  deepEqual([status('email'), status('tui')], [{ text: 'Email · could not check', state: 'failed' },
    { text: 'Terminal · could not check', state: 'failed' }], 'the save before it does not land late');
  deepEqual([...differences('mail-preview'), ...differences('tui-preview')], [], 'no stale differences stay behind');
  await parity.sync(CLEAN);
  equal(status('tui').text, 'Terminal · no differences found at 80 characters');
});

test('a render that fails partway marks both surfaces could not check and clears the difference lists', async (t) => {
  const { document, $, parity, mounted, status, differences } = setup();
  await parity.sync(DIFFERENT);
  $('#mail-preview').hidden = false;
  $('#mail-preview [data-slot=button]').focus();
  const list = $('#tui-preview [data-slot=agility-surface-differences] ul');
  const replace = t.mock.method(list, 'replaceChildren', () => { throw new Error('render failed'); });
  doesNotThrow(() => mounted.sync(DIFFERENT));
  await mounted.settled();
  equal(replace.mock.callCount(), 1);
  equal(mounted.line.hasAttribute('aria-busy'), false);
  equal(document.activeElement, $('#mail-preview-differences'));
  for (const [surface, id, name] of [['email', 'mail-preview', 'Email'], ['tui', 'tui-preview', 'Terminal']]) {
    const box = `#${id} [data-slot=agility-surface-differences]`;
    deepEqual(status(surface), { text: `${name} · could not check`, state: 'failed' });
    equal($(`${box} p`).textContent, `Could not compare the saved page with ${name}.`);
    equal($(`${box} ul`).hidden, true);
    deepEqual(differences(id), []);
  }
  replace.mock.restore();
  await parity.sync(CLEAN);
  equal(status('tui').text, 'Terminal · no differences found at 80 characters');
});
