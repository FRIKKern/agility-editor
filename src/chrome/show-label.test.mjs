import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { backToProof, showLabels } from './show-label.js';
import { mountSurfaceParity } from './surface-parity.js';
import { richLetterSection } from '../../test-support/rich-letter-page.mjs';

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

test('a Show button names its block as its row does: a short name as it is, a longer one cut at a word', () => {
  deepEqual(showLabels('Figure'), { label: 'Show Figure', name: 'Show Figure on the Web canvas' });
  deepEqual(showLabels('Return to the top'),
    { label: 'Show Return to the top', name: 'Show Return to the top on the Web canvas' });
  // A cut after a full stop drops it, so the ellipsis never follows one (short-label.js).
  deepEqual(showLabels(CUT), { label: 'Show Start with a shape…', name: `Show ${CUT} on the Web canvas` });
  // The spoken name drops a name's own full stop before "on the Web canvas", never doubling the punctuation.
  deepEqual(showLabels('The Old Library, side entrance.'), { label: 'Show The Old Library, side…',
    name: 'Show The Old Library, side entrance on the Web canvas' });
  deepEqual(showLabels('Wait...').name, 'Show Wait... on the Web canvas');
  deepEqual(showLabels('x'.repeat(30)).label, `Show ${'x'.repeat(23)}…`);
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
    ok(name.startsWith(visible.replace(/…$/u, '')), `"${name}" holds its visible label "${visible}"`);
    return [li.querySelector(':scope > span')?.textContent?.split(' — ')[0], visible, name];
  });
  deepEqual(rows('mail-preview'), [
    ['Image', 'Show Image', 'Show Image on the Web canvas'],
    ['Return to the top', 'Show Return to the top', 'Show Return to the top on the Web canvas'],
    [LINK, 'Show Go back up to where…', `Show ${LINK} on the Web canvas`],
  ]);
  // Terminal names the same links: no heading on the page carries #nowhere.
  deepEqual(rows('tui-preview'), [
    ['Return to the top', 'Show Return to the top', 'Show Return to the top on the Web canvas'],
    [LINK, 'Show Go back up to where…', `Show ${LINK} on the Web canvas`],
    ['Image', 'Show Image', 'Show Image on the Web canvas'],
    [CUT, 'Show Start with a shape…', `Show ${CUT} on the Web canvas`],
  ]);
});

test('Terminal\'s one stacking note names each group by the words its blocks\' Show buttons use', async () => {
  const { document } = new JSDOM(`<!doctype html><div data-slot="agility-surface-bar"><ui-segmented-control
    aria-label="Preview surface"></ui-segmented-control></div>${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}"><p role="status"></p></section>`).join('')}`).window;
  const region = (/** @type {string} */ id) => ({ region: /** @type {HTMLElement} */ (document.getElementById(id)) });
  const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('[data-slot]')),
    { email: region('mail-preview'), tui: region('tui-preview') }, () => {});
  parity.sync(richLetterSection());
  await parity.settled();
  const rows = [...document.querySelectorAll('#tui-preview li')];
  const notes = rows.filter((li) => /side by side/.test(li.textContent ?? ''));
  deepEqual(notes.map((li) => [li.querySelector(':scope > span')?.textContent, li.querySelector('ui-button')]), [[
    'Web places these side by side; here they stack in one column: “Read the full issue” and “Add to calendar”; '
    + '“The east beds on Monday.” and “This month on the plots”; “42, plots tended”, “3.1 t, compost made” and '
    + '“18, new members”; “See the plots” and “Past letters”.', null]]);
  // The image row and its button name the block alike: the caption, cut short on the button.
  const image = rows.find((li) => li.textContent?.startsWith('The east beds'));
  deepEqual([image?.querySelector(':scope > span')?.textContent,
    image?.querySelector('[data-slot=button]')?.textContent],
  ['The east beds on Monday — Shown as a text stand-in.', 'Show The east beds on Monday.']);
  equal(image?.querySelector('ui-button')?.getAttribute('aria-label'),
    'Show The east beds on Monday on the Web canvas');
});

test('Back to Proof brings the entire Show button back into the window', () => {
  const { window } = new JSDOM('<ui-button><button data-slot="button">Show Open map</button></ui-button>');
  try {
    const button = /** @type {HTMLElement} */ (window.document.querySelector('button'));
    const calls = [];
    button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 750, bottom: 786 });
    button.scrollIntoView = options => calls.push(options);
    backToProof(button);
    equal(window.document.activeElement, button);
    deepEqual(calls, [{ block: 'center', inline: 'nearest', behavior: 'instant' }]);
    // The row at the window's top covers it too.
    window.getComputedStyle = () => /** @type {any} */ ({ scrollPaddingTop: '57px' });
    for (const [top, moves] of [[20, 1], [61, 0]]) {
      calls.length = 0;
      button.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, bottom: top + 36 });
      backToProof(button);
      equal(calls.length, moves, `${top} px down`);
    }
  } finally {
    window.close();
  }
});
