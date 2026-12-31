// The summary beside the surface switch follows the Proof: before a check it shows only what the Proof says, and the
// problems on Web and each surface only once the Proof lists its result.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { readerProofNotes } from '../../scripts/lib/dev-live-page.mjs';
import { mountStandaloneProof } from './standalone-proof.js';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const PROOF = `<div id="proof-status" role="status"><p id="proof-state">Not checked yet</p><p id="proof-summary"></p>
  <ul id="proof-issues"></ul><p id="proof-empty" hidden></p><div id="proof-surfaces" hidden></div>
  <p id="proof-parity"></p><p id="proof-warnings"></p></div><p id="proof-next" hidden></p>`;
const blocks = [
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'go', type: 'action', label: 'Return to the top', href: '#nowhere' },
];
/** @type {import('./standalone-shell.js').Draft} */
const saved = /** @type {any} */ ({ section: { id: 'story', type: 'section', blocks }, rev: '2' });
const result = (status) => ({
  bundle: { status, rev: '2', diffs: [1280, 390].map((width) => ({ width, changed_px: 0 })), laws: [] },
});

test('before a check the summary says what the Proof says; after one it counts what the Proof lists', async () => {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>${PROOF}
    ${['mail-preview', 'tui-preview'].map((id) => `<section id="${id}" hidden><p role="status"></p></section>`)
    .join('')}`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const proof = mountStandaloneProof(document, () => {});
  const regions = { email: { region: $('#mail-preview') }, tui: { region: $('#tui-preview') } };
  const parity = mountSurfaceParity($('[data-slot=agility-surface-bar]'), regions, () => {}, $('#proof-surfaces'));
  const web = () => $('[data-slot=agility-surface-parity] [data-surface=web]').textContent;
  /** What the summary shows: its parts not set to display none, and the separators between them. */
  const line = () => [...$('[data-slot=agility-surface-parity]').childNodes]
    .filter((node) => node.nodeType !== 1 || /** @type {HTMLElement} */ (node).style.display !== 'none')
    .map((node) => node.textContent).join('');
  const described = () => $('#surface-parity-email').textContent;
  parity.sync(saved.section);
  await parity.settled();
  equal(web(), 'Not checked yet', 'the dead link is not counted while the Proof lists nothing');
  equal(line(), 'Not checked yet', 'no surface counts before a check, as the Proof shows none');
  match(described(), /^Email: \d+ differences? from Web$/,
    'the hidden part still describes the Email switch');
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  equal(line(), 'Checking');
  proof.showBundle(saved, result('pass'));
  equal($('#proof-surfaces').hidden, false);
  match(line(), /^1 problem on Web · Email: \d+ differences? from Web · Terminal: \d+$/, 'once listed');
  proof.showProof('Not checked yet', 'Draft changed since the last check. Run Check page again.');
  equal(line(), 'Not checked yet');
  proof.showBundle(saved, result('fail'));
  match(line(), /^Blocked · Email: \d+ differences? from Web · Terminal: \d+$/,
    'a blocked result leads with Blocked, as the Proof does, never only the counts beside it');
  proof.showBundle(saved, result('pass'));
  equal(web(), '1 problem on Web', 'a passing result counts the problems on Web again');
  const untitled = /** @type {any} */ ({ ...saved, section: { ...saved.section,
    blocks: [{ ...blocks[0], heading: '' }, { ...blocks[0], id: 'more' }, blocks[1]] } });
  proof.showBundle(untitled, result('pass'));
  match(line(), /^Write a title first · 1 problem on Web · Email: \d+ differences? from Web · Terminal: \d+$/,
    'a title to write stands before the count and does not hide it');
  proof.showBundle(untitled, result('fail'));
  equal(web(), 'Blocked', 'a blocked result says Blocked alone');
  proof.showProof('Couldn’t check',
    'Check page couldn’t reach the editor’s server, so this version wasn’t checked.');
  equal(line(), 'Couldn’t check',
    'a check that couldn’t run lists nothing, so the summary says what the Proof says');
});

test('a check blocked by layout alone says Blocked in the summary, not only the surface counts', async () => {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>${PROOF}
    <section id="mail-preview" hidden></section><section id="tui-preview" hidden></section>`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const proof = mountStandaloneProof(document, () => {});
  const regions = { email: { region: $('#mail-preview') }, tui: { region: $('#tui-preview') } };
  mountSurfaceParity($('[data-slot=agility-surface-bar]'), regions, () => {}, $('#proof-surfaces'));
  const web = () => $('[data-slot=agility-surface-parity] [data-surface=web]').textContent;
  const fine = /** @type {any} */ ({ ...saved, section: { ...saved.section, blocks: blocks.slice(0, 1) } });
  proof.showBundle(fine, result('fail'));
  equal($('#proof-state').textContent, 'Blocked');
  equal(web(), 'Blocked', 'no dead link to count, and still not silent beside a blocked Proof');
  proof.showProof('Checking', 'Checking Web at 5 widths…');
  equal(web(), 'Checking');
  proof.showBundle(fine, result('pass'));
  equal(web(), '', 'a clean result has nothing to count on Web');
});

const SUBHEADING = { id: 'sub', type: 'heading', heading: '', level: 2 };
const UNTITLED = { id: 'title', type: 'heading', heading: '', level: 1 };
const WALKS = { id: 'walks', type: 'paragraph', text: 'Hill walks' };
const NO_HEADING = 'The heading has no words yet, so the live page has no heading. Give it words.';

/** What the author reads after a passing check of `on`: Proof's headline, the summary, its Web part, and the rows
 * under Proof. The warnings are the ones the dev server finds on the page, and `more`.
 * @param {object[]} on @param {string[]} [more] */
async function passed(on, more = []) {
  const { document } = new JSDOM(`<!doctype html><nav><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div></nav>${PROOF}
    <section id="mail-preview" hidden></section><section id="tui-preview" hidden></section>`).window;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
  const proof = mountStandaloneProof(document, () => {});
  const regions = { email: { region: $('#mail-preview') }, tui: { region: $('#tui-preview') } };
  const parity = mountSurfaceParity($('[data-slot=agility-surface-bar]'), regions, () => {}, $('#proof-surfaces'));
  const draft = /** @type {any} */ ({ ...saved, section: { ...saved.section, blocks: on } });
  parity.sync(draft.section);
  await parity.settled();
  const notes = readerProofNotes(draft, [], false);
  proof.showBundle(draft, { ...result('pass'), ...notes, headingWarnings: [...notes.headingWarnings, ...more] });
  return { headline: $('#proof-state').textContent, summary: $('[data-slot=agility-surface-parity]').textContent,
    web: $('[data-slot=agility-surface-parity] [data-surface=web]').textContent,
    rows: [...document.querySelectorAll('#proof-issues > li')].map((row) => row.firstChild?.textContent) };
}

test('an empty title and an empty heading above it: the line asks for the title and counts the warning', async () => {
  const { headline, summary, web, rows } = await passed([SUBHEADING, UNTITLED, WALKS]);
  deepEqual(rows, ['Write a title first.', NO_HEADING], 'the list has the title and one warning');
  equal(web, 'Write a title first · 1 warning on Web');
  for (const line of [headline, summary]) match(line, /^Write a title first · 1 warning on Web · .*Email\b.*Terminal/);
});

test('with a problem on Web too, the title leads, then its warning, then the problem, in both lines', async () => {
  const { headline, summary, web } = await passed([SUBHEADING, UNTITLED, WALKS, blocks[1]]);
  equal(web, 'Write a title first · 1 warning on Web · 1 problem on Web');
  for (const line of [headline, summary]) ok(line.startsWith(`${web} · `), line);
});

test('two warnings beside an empty title are counted as two, and the title is not a third', async () => {
  // A check that passes finds one at most today, so the second is handed in.
  const second = 'Intro has no value yet, so readers’ headings start at level 3. Give it a fallback.';
  const { headline, web, rows } = await passed([SUBHEADING, UNTITLED, WALKS], [second]);
  deepEqual(rows, ['Write a title first.', NO_HEADING, second]);
  equal(web, 'Write a title first · 2 warnings on Web');
  ok(headline.startsWith(`${web} · `), headline);
});

test('a warning about the empty title itself is one fault, so the line asks for the title alone', async () => {
  const { headline, summary, web, rows } = await passed([UNTITLED, WALKS]);
  deepEqual(rows, [NO_HEADING], 'one row, and its Show leads to the title');
  equal(web, 'Write a title first');
  for (const line of [headline, summary]) {
    ok(line.startsWith(`${web} · `), line);
    doesNotMatch(line, /warning/);
  }
});

test('an empty title and no warning: the line asks for the title alone, as before', async () => {
  const { headline, summary, web, rows } = await passed([UNTITLED, { ...blocks[0], id: 'more' }, WALKS]);
  deepEqual(rows, ['Write a title first.']);
  equal(web, 'Write a title first');
  for (const line of [headline, summary]) {
    ok(line.startsWith(`${web} · `), line);
    doesNotMatch(line, /warning/);
  }
});
