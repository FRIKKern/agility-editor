// The summary beside the surface switch says what the Proof headline says, in its words and counts, problems on Web
// first; the Proof note gives a dead #link Show, as it does a refused image.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {object[]} blocks */
const page = (blocks) => ({ id: 'story', type: 'section', blocks });
const CLEAN = page([
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
]);

function setup() {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>
    ${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}" hidden><p role="status"></p></section>`).join('')}`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const status = (/** @type {string} */ key) => ({ text: $(`[data-surface=${key}]`).textContent });
  const proofNote = document.body.appendChild(document.createElement('div'));
  return { document, $, status, proofNote };
}

test('the summary beside the switch says what the Proof headline says, problems on Web first', async () => {
  const { document, $, status, proofNote } = setup();
  /** @type {[string, string | undefined][]} */ const shownProblems = [];
  const bar = $('[data-slot=agility-surface-bar]');
  const regions = { email: { region: $('#mail-preview') }, tui: { region: $('#tui-preview') } };
  const mounted = mountSurfaceParity(bar, regions, () => {}, proofNote, (id, _back, fix) => {
    shownProblems.push([id, fix]);
  });
  const dead = page([...CLEAN.blocks, { id: 'go', type: 'action', label: 'Go', href: '#nowhere' },
    { id: 'pic', type: 'figure', src: 'javascript:alert(1)', alt: 'A trap' }]);
  mounted.sync(dead);
  await mounted.settled();
  const line = document.querySelector('[data-slot=agility-surface-parity]')?.textContent ?? '';
  equal(line.split(' · ')[0], '2 problems on Web');
  equal(status('web').text, '2 problems on Web');
  ok(line.startsWith('2 problems on Web · '), 'the separator is its own text, outside the inline-block part');
  // The same counts and words the Proof headline gives for this comparison.
  const told = /** @type {RegExpMatchArray} */ (
    line.match(/(\d+ differences? from the Web page in Email|Email can’t be built)/));
  ok(told, line);
  // The dead link has Show, as the refused image below it does; Show leads to Link URL.
  const shows = [...proofNote.querySelectorAll('p')].filter((p) => p.querySelector('ui-button'));
  deepEqual(shows.map((p) => p.querySelector('ui-button')?.getAttribute('aria-label')),
    ['Show Go on the Web canvas', 'Show A trap on the Web canvas']);
  /** @type {HTMLElement} */ (shows[0].querySelector('[data-slot=button]')).click();
  deepEqual(shownProblems, [['go', 'href']]);
  mounted.sync(CLEAN);
  await mounted.settled();
  equal(status('web').text, '', 'no problems: the summary starts with the surfaces');
});
