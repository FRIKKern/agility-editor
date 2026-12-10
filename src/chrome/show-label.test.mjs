import { deepEqual, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { showLabels } from './show-label.js';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const WORDS = 'Start with a shape. See how it fits on a wide page.';
const CUT = 'Start with a shape. See how it fits on a wide…';
const LINK = 'Go back up to where this long page starts';
const SECTION = { id: 'story', type: 'section', blocks: [
  { id: 'img', type: 'figure', src: 'data:image/png;base64,AAAA' },
  { id: 'up', type: 'action', label: 'Return to the top', href: '#nowhere' },
  { id: 'back', type: 'action', label: LINK, href: '#nowhere' },
  { id: 'p1', type: 'paragraph', text: WORDS, binding: { field: 'n'.repeat(72), fallback: WORDS } },
] };

test('a short block name reads on its Show button as it is; a longer one reads as its type', () => {
  deepEqual(showLabels('Figure', 'figure'), { label: 'Show Figure', name: 'Show Figure on the Web canvas' });
  deepEqual(showLabels('Return to the top', 'action'),
    { label: 'Show Return to the top', name: 'Show Return to the top on the Web canvas' });
  deepEqual(showLabels(CUT, 'paragraph'),
    { label: 'Show Paragraph', name: `Show Paragraph “${CUT}” on the Web canvas` });
  deepEqual(showLabels(`${'x'.repeat(30)}`, 'made-up').label, 'Show Made up');
});

test('Email and Terminal Show buttons share one rule: a short visible label, the full words in the name', async () => {
  const { document } = new JSDOM(`<!doctype html><div data-slot="agility-surface-bar"><ui-segmented-control
    aria-label="Preview surface"></ui-segmented-control></div>${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}"><p role="status"></p></section>`).join('')}`).window;
  const region = (/** @type {string} */ id) => ({ region: /** @type {HTMLElement} */ (document.getElementById(id)) });
  const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('[data-slot]')),
    { email: region('mail-preview'), tui: region('tui-preview') }, () => {});
  parity.sync(SECTION);
  await parity.settled();
  const rows = (/** @type {string} */ id) => [...document.querySelectorAll(`#${id} li`)].map((li) => {
    const host = /** @type {HTMLElement} */ (li.querySelector('ui-button'));
    const visible = host.querySelector('[data-slot=button]')?.textContent ?? '';
    const name = host.getAttribute('aria-label') ?? '';
    ok(name.startsWith(visible), `"${name}" holds its visible label "${visible}"`);
    return [li.querySelector(':scope > span')?.textContent?.split(' — ')[0], visible, name];
  });
  deepEqual(rows('mail-preview'), [
    ['Image', 'Show Image', 'Show Image on the Web canvas'],
    ['Return to the top', 'Show Return to the top', 'Show Return to the top on the Web canvas'],
    [LINK, 'Show Action', `Show Action “${LINK}” on the Web canvas`],
  ]);
  // Terminal names the same links: no heading on the page carries #nowhere.
  deepEqual(rows('tui-preview'), [
    ['Return to the top', 'Show Return to the top', 'Show Return to the top on the Web canvas'],
    [LINK, 'Show Action', `Show Action “${LINK}” on the Web canvas`],
    ['Image', 'Show Image', 'Show Image on the Web canvas'],
    [CUT, 'Show Paragraph', `Show Paragraph “${CUT}” on the Web canvas`],
  ]);
});
