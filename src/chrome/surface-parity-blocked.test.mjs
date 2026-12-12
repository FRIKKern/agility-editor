import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {object[]} blocks */
const page = (blocks) => ({ id: 'story', type: 'section', blocks: [
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 }, ...blocks] });

function setup() {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>
    ${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}" hidden><h2>${id}</h2><p role="status"></p></section>`).join('')}`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const region = (/** @type {string} */ id) => ({ region: $(`#${id}`) });
  const mounted = mountSurfaceParity($('[data-slot=agility-surface-bar]'),
    { email: region('mail-preview'), tui: region('tui-preview') }, () => {});
  const parity = { sync: async (/** @type {unknown} */ saved) => {
    mounted.sync(saved);
    await mounted.settled();
  } };
  const differences = (/** @type {string} */ id) =>
    [...document.querySelectorAll(`#${id} li > span`)].map(({ textContent }) => textContent);
  const status = (/** @type {string} */ key) => ({
    text: $(`[data-surface=${key}]`).textContent, state: $(`[data-surface=${key}]`).dataset.parity,
  });
  return { $, parity, differences, status };
}

test('Email that cannot be built says so next to the switch and above its rows', async () => {
  const { $, parity, status, differences } = setup();
  await parity.sync(page([{ id: 'trap', type: 'figure', src: 'javascript:alert(1)', alt: 'A trap' }]));
  // Beside the switch, the headline's words; the image the web page refuses counts as a problem on Web first.
  deepEqual([status('web').text, status('email')],
    ['1 problem on Web', { text: 'Email can’t be built', state: 'differs' }]);
  equal($('#mail-preview [data-slot=agility-surface-differences] p').textContent,
    'Email can’t be built until the issues below are fixed. Mail apps are checked under Client support.');
  deepEqual(differences('mail-preview'),
    ['A trap — the URL is outside the allowed mail URL schemes']);
  await parity.sync(page([{ id: 'plain', type: 'figure', src: '/plain.png', caption: 'Plain' }]));
  deepEqual(status('email'), { text: '1 difference from the Web page in Email', state: 'differs' });
  deepEqual(differences('mail-preview'),
    ['Plain — Image “Plain” has no alt text, so it is left out of the email. Add alt text to send it.']);
});
