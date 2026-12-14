// Every line of the Proof note that names one block has Show, as Email's and Terminal's rows do: no URL yet, no value
// yet and starter words, beside the dead links and refused images. Show leads to the field that fixes it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const blocks = [
  { id: 'title', type: 'heading', heading: 'Write a heading', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Seasonal notes from the garden.', binding: { field: 'intro' } },
  { id: 'empty-link', type: 'action', label: 'Read the growing guide' },
  { id: 'dead-link', type: 'action', label: 'Visit the seed library', href: '#gone' },
  { id: 'bad-img', type: 'figure', src: 'javascript:alert(1)', alt: 'Refused' },
];

/** Each line that names a block: its start, the block its Show leads to, and the field that fixes it. */
const NAMED = [
  ['intro has no value yet.', 'intro', 'binding'],
  ['Action “Read the growing guide” has no URL yet.', 'empty-link', 'href'],
  ['Heading “Write a heading” still says its starter words.', 'title', 'heading'],
  ['Action “Visit the seed library” links to #gone', 'dead-link', 'href'],
  ['Image “Refused” has an address', 'bad-img', 'src'],
];

/** @param {object[]} section */
async function mounted(section) {
  const { document } = new JSDOM(`<!doctype html><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div>
    ${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}" hidden><h2>${id}</h2><p role="status"></p></section>`).join('')}
    <div id="proof-status" tabindex="0"></div>`).window;
  const region = (/** @type {string} */ id) => ({ region: /** @type {HTMLElement} */ (document.getElementById(id)) });
  const note = document.createElement('div');
  document.body.append(note);
  /** @type {{ id: string, onBack: () => void, fix?: string }[]} */ const shown = [];
  const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('div')),
    { email: region('mail-preview'), tui: region('tui-preview') }, () => {}, note,
    (id, onBack, fix) => shown.push({ id, onBack, fix }));
  parity.sync({ id: 's', type: 'section', blocks: section }, [{ name: 'intro' }]);
  await parity.settled();
  const lines = [...note.querySelectorAll('p')].map((line) => ({ line,
    words: line.firstChild?.textContent ?? '',
    show: /** @type {HTMLElement | null} */ (line.querySelector('ui-button [data-slot=button]')) }));
  return { document, lines, shown };
}

test('each Proof line that names a block has Show, which leads to the field that fixes it', async () => {
  const { document, lines, shown } = await mounted(blocks);
  for (const [start, id, fix] of NAMED) {
    const found = lines.filter(({ words }) => words.startsWith(start));
    equal(found.length, 1, `one line says ${start}: ${lines.map(({ words }) => words).join(' / ')}`);
    const [{ show }] = found;
    ok(show, `${start} has Show`);
    ok(/^Show \S/.test(show.textContent ?? ''), `its Show says which block: ${show.textContent}`);
    ok(show.getAttribute('aria-label')?.endsWith(' on the Web canvas'), show.getAttribute('aria-label') ?? '');
    show.click();
    deepEqual(shown.map((each) => [each.id, each.fix]).at(-1), [id, fix], `Show on ${start}`);
    show.tabIndex = 0; // BarkUI makes it a Tab stop in the browser
    shown.at(-1)?.onBack();
    equal(document.activeElement, show, 'Back to Proof returns to that Show');
  }
  equal(lines.filter(({ show }) => show).length, NAMED.length, 'no line without a block has Show');
});

test('two starter lines alike each Show their own block', async () => {
  const twins = [{ ...blocks[0], id: 'one' }, { ...blocks[0], id: 'two' }];
  const { lines, shown } = await mounted(twins);
  const shows = lines.filter(({ words }) => words.startsWith(NAMED[2][0])).map(({ show }) => show);
  equal(shows.length, 2);
  for (const show of shows) show?.click();
  deepEqual(shown.map(({ id }) => id), ['one', 'two']);
});
