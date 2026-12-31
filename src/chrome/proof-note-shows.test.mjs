// Every line of the Proof note that names one block has Show, as Email's and Terminal's rows do: no URL yet, no value
// yet and starter words, beside the dead links and refused images. Show leads to the field that fixes it.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { formPatch } from '../core/form-content.js';
import { createM1Page } from '../model/m1-page.js';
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
    shown.at(-1)?.onBack();
    equal(document.activeElement, show, 'Back to Proof returns to that Show');
    equal(show.getAttribute('tabindex'), '0', 'which now holds the note\'s one Tab stop');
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

test('the Show buttons are one Tab stop: Up, Down, Home and End move between them', async () => {
  const { document, lines } = await mounted(blocks);
  const shows = /** @type {HTMLElement[]} */ (lines.flatMap(({ show }) => show ? [show] : []));
  equal(shows.length, 5, 'the three new lines and the dead link and refused image');
  const stops = () => shows.map((show) => show.getAttribute('tabindex'));
  deepEqual(stops(), ['0', '-1', '-1', '-1', '-1'], 'the first holds the stop');
  ok(shows.every((show) => show.getAttribute('aria-keyshortcuts') === 'ArrowUp ArrowDown Home End'));
  const press = (/** @type {string} */ key) => /** @type {HTMLElement} */ (document.activeElement)
    .dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  shows[0].focus();
  equal(press('ArrowUp'), false, 'Up on the first is taken, and stays');
  equal(document.activeElement, shows[0]);
  press('ArrowDown');
  equal(document.activeElement, shows[1]);
  deepEqual(stops(), ['-1', '0', '-1', '-1', '-1'], 'the stop follows focus');
  press('End');
  equal(document.activeElement, shows[4]);
  press('ArrowDown');
  equal(document.activeElement, shows[4], 'Down on the last stays');
  press('Home');
  equal(document.activeElement, shows[0]);
  equal(press('Tab'), true, 'Tab is left to the browser, which leaves the note');
});

test('a lone Show is the stop, with no arrow keys to name', async () => {
  const { lines } = await mounted([blocks[2]]);
  const shows = lines.flatMap(({ show }) => show ? [show] : []);
  const said = shows.map((show) => [show.getAttribute('tabindex'), show.getAttribute('aria-keyshortcuts')]);
  deepEqual(said, [['0', null]]);
});

test('Show points to the starter intro after the author writes a form title and question', async () => {
  const { state, blockIds: [id] } = instantiateTemplate('form-group', {
    section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
  });
  const form = state.section.blocks.find((block) => block.id === id);
  ok(form);
  const set = formPatch(form, { 'form-title': 'Visit', 'form-label-0': 'When?' });
  const { lines, shown } = await mounted([{ ...form, ...set }]);
  const show = lines.find(({ words }) => words.startsWith('Form “Visit” still says its starter words.'))?.show;
  ok(show, 'missing Show for the starter instructions');
  show.click();
  deepEqual(shown.map((row) => [row.id, row.fix]), [[id, 'form-intro']]);
});

test('a checked task keeps all three Hero Shows and gets its own line in page order', async () => {
  const { state, blockIds } = instantiateTemplate('hero', {
    section: createM1Page(), schema: { type: 'document', fields: [] }, doc: {},
  });
  const hero = state.section.blocks.filter(({ id }) => blockIds.includes(id));
  const task = { id: 'tasks', type: 'list', task: true, items: ['Milk', { text: 'Second point', checked: true }] };
  const heading = 'Heading “Introduce your page” still says its starter words.';
  const intro = 'Paragraph “Explain what readers will find here” still says its starter words.';
  const action = 'Action “Name this link” still says its starter words and links to example.com.';
  const next = ' Write your own before you publish.';
  const targets = [[hero[0].id, 'heading'], [hero[1].id, 'text'], [hero[2].id, 'label']];
  for (const extra of [[], [task]]) {
    const { lines, shown } = await mounted([...extra, ...hero]);
    const starters = lines.filter(({ words }) => words.includes('still says its starter words'));
    const list = extra.length ? ['List “Milk” still says its starter words.'] : [];
    deepEqual(starters.map(({ words }) => words.trimEnd()), [...list, heading, intro, action + next]);
    for (const { show } of starters) {
      ok(show);
      show.click();
    }
    deepEqual(shown.map(({ id, fix }) => [id, fix]), extra.length ? [['tasks', undefined], ...targets] : targets);
  }
  const plain = { id: 'plain', type: 'list', items: ['First point', 'Second point'] };
  const { lines } = await mounted([...hero, plain, task]);
  equal(lines[0].words, '5 blocks still have their starter words: Heading “Introduce your page”, '
    + 'Paragraph “Explain what readers will find here”, Action “Name this link” (also links to example.com), '
    + 'List “First point”, List “Milk”.' + next);
  equal(lines[0].show, null);
});
