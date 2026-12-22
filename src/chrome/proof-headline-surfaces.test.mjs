// The Proof headline names every surface: clean ones once, then each surface that differs, can't be built or wasn't
// checked, with the counts its own preview lists. The surface comparison tells the headline through the Proof's
// surface note; Blocked, Not checked yet and Checking never change with it.
import { deepEqual, equal, match } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { CLEAN, CLEAN_WITH_GAPS, SURFACES_EVENT, surfacesHeadline } from './proof-headline.js';
import { mountStandaloneProof, readerNotes } from './standalone-proof.js';
import { mountSurfaceParity } from './surface-parity.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const matches = { state: 'matches', differences: [] };
const unchecked = { state: 'unchecked', differences: [] };
const differs = (/** @type {number} */ count) =>
  ({ state: 'differs', differences: Array(count).fill({ message: 'x' }) });
const clean = { status: 'pass', rev: '1', laws: [], diffs: [320, 1440].map((width) => ({ width, changed_px: 0 })) };

test('the headline says clean once for every clean surface, then what differs elsewhere', () => {
  equal(surfacesHeadline(CLEAN, { email: matches, tui: matches }), 'Clean on Web, Email and Terminal');
  equal(surfacesHeadline(CLEAN, { email: differs(2), tui: differs(1) }),
    'Clean on Web · Email: 2 differences from Web · Terminal: 1');
  equal(surfacesHeadline(CLEAN, { email: matches, tui: differs(3) }),
    'Clean on Web and Email · Terminal: 3 differences from Web');
  equal(surfacesHeadline(CLEAN_WITH_GAPS, { email: differs(1), tui: matches }),
    'Clean on Web and Terminal, with gaps · Email: 1 difference from Web');
  equal(surfacesHeadline(CLEAN, { email: { ...differs(1), blocked: true }, tui: matches }),
    'Clean on Web and Terminal · Email can’t be built');
  equal(surfacesHeadline(CLEAN, { email: unchecked, tui: { state: 'failed', differences: [] } }),
    'Clean on Web · Email and Terminal not checked');
  equal(surfacesHeadline(CLEAN, undefined), CLEAN, 'no surface comparison: the Web headline alone');
});

test('a link to a missing link target is a problem on Web, so the headline never says Web is clean', () => {
  const dead = ['Action “Top” links to #gone, but no heading on this page has that link target.'];
  equal(surfacesHeadline(CLEAN, { email: differs(1), tui: differs(2), deadLinks: dead }),
    '1 problem on Web · Email: 1 difference from Web · Terminal: 2');
  equal(surfacesHeadline(CLEAN_WITH_GAPS, { email: matches, tui: matches, deadLinks: [...dead, ...dead] }),
    '2 problems on Web, with gaps · Clean on Email and Terminal');
  equal(surfacesHeadline(CLEAN, { email: matches, tui: matches, deadLinks: [] }), 'Clean on Web, Email and Terminal');
});

test('the standalone Proof headline follows the surface comparison only while its proof is clean', (t) => {
  const { doc, elements } = standaloneFixture(t);
  const { showProof, showBundle } = mountStandaloneProof(/** @type {any} */ (doc), () => {});
  const state = elements.get('proof-state');
  const status = elements.get('proof-status');
  const tell = (/** @type {object} */ email, /** @type {object} */ tui) =>
    elements.get('proof-surfaces').dispatchEvent(new CustomEvent(SURFACES_EVENT, { detail: { email, tui } }));
  const blocks = [{ type: 'paragraph', id: 'p', text: 'Words.' }];
  const saved = /** @type {any} */ ({ section: { blocks }, fields: [], rev: '1' });

  showProof('Not checked yet');
  tell(differs(2), matches);
  equal(state.textContent, 'Not checked yet', 'no result: the comparison waits for one');
  equal(status.getAttribute('tabindex'), '-1', 'still no Tab stop');
  showBundle(saved, { bundle: clean });
  equal(state.textContent, 'Clean on Web and Terminal · Email: 2 differences from Web');
  equal(status.getAttribute('tabindex'), '0');
  tell(matches, matches);
  equal(state.textContent, 'Clean on Web, Email and Terminal', 'a new comparison rewrites the headline');

  showProof('Checking', 'Checking Web at 5 widths…');
  tell(differs(1), differs(1));
  equal(state.textContent, 'Checking');
  const law = { id: 'missing-alt', status: 'fail', measured: 1 };
  showBundle(saved, { bundle: { ...clean, status: 'fail', laws: [law] } });
  equal(state.textContent, 'Blocked');
  tell(matches, matches);
  equal(state.textContent, 'Blocked', 'Blocked stays Blocked');
});

test('the surface comparison tells the Proof note what Email and Terminal found', async () => {
  const { document } = new JSDOM(`<!doctype html><div data-slot="agility-surface-bar">
    <ui-segmented-control aria-label="Preview surface"></ui-segmented-control></div>
    ${['mail-preview', 'tui-preview'].map((id) =>
    `<section id="${id}" hidden><h2>${id}</h2><p role="status"></p></section>`).join('')}`).window;
  const region = (/** @type {string} */ id) => ({ region: /** @type {HTMLElement} */ (document.getElementById(id)) });
  const note = document.createElement('div');
  /** @type {string[]} */ const told = [];
  note.addEventListener(SURFACES_EVENT, (/** @type {any} */ { detail: { email, tui } }) =>
    told.push(`${email.state} ${email.differences.length}, ${tui.state} ${tui.differences.length}`));
  const parity = mountSurfaceParity(/** @type {HTMLElement} */ (document.querySelector('div')),
    { email: region('mail-preview'), tui: region('tui-preview') }, () => {}, note);
  deepEqual(told, ['unchecked 0, unchecked 0'], 'before any save');
  parity.sync({ id: 's', type: 'section', blocks: [{ id: 'h', type: 'heading', heading: 'Trail', level: 1 },
    { id: 'a', type: 'action', label: 'Back', href: '/back' }] });
  await parity.settled();
  equal(told.length, 2);
  deepEqual(told[1].split(', ').map((each) => each.split(' ')[0]), ['differs', 'matches']);
  parity.sync({ read() {} });
  await parity.settled();
  equal(told.at(-1), 'failed 0, failed 0', 'a save it cannot copy');
});

test('after a publish request with problems on Web, the next step names them, never calling the page ready', (t) => {
  const { doc, elements } = standaloneFixture(t);
  const { showBundle, showPublished } = mountStandaloneProof(/** @type {any} */ (doc), () => {});
  const saved = /** @type {any} */ ({ section: { blocks: [{ type: 'paragraph', id: 'p', text: 'W.' }] }, rev: '1' });
  showBundle(saved, { bundle: clean });
  const deadLinks = [{ blockId: 'go', message: 'Action “Go” links to #nope.', fix: 'href' }];
  elements.get('proof-surfaces').dispatchEvent(new CustomEvent(SURFACES_EVENT,
    { detail: { email: matches, tui: matches, deadLinks, refused: [{}] } }));
  equal(elements.get('proof-state').textContent, '2 problems on Web · Clean on Email and Terminal');
  showPublished();
  const next = elements.get('proof-next');
  equal(next.hidden, false);
  match(next.textContent, /^Checked: 2 problems on Web\. They don’t block publishing\. Your site publishes it;/);
});

test('after a publish request, starter links and blocks readers won’t see are counted, never called ready', (t) => {
  // Proof's note lists them, so Publish request warns with the same counts; it doesn't block: an author may mean it.
  const { doc, elements } = standaloneFixture(t);
  const { showBundle, showPublished } = mountStandaloneProof(/** @type {any} */ (doc), () => {});
  const blocks = [{ id: 'h', type: 'action', label: 'Plan your visit', href: 'https://example.com/' },
    { id: 'p', type: 'action', label: 'Find us', href: 'https://example.com/' },
    { id: 'i1', type: 'image' }, { id: 'i2', type: 'image' }];
  showBundle(/** @type {any} */ ({ section: { blocks }, rev: '1' }), { bundle: clean, omitted: 2 });
  showPublished();
  const next = elements.get('proof-next').textContent;
  equal(next, 'Checked: 2 blocks with a starter link and 2 blocks readers won’t see. They don’t block publishing. '
    + 'Your site publishes it; this local copy of the editor doesn’t, so nothing was sent.');
  showBundle(/** @type {any} */ ({ section: { blocks: blocks.slice(1, 2) }, rev: '2' }), { bundle: clean });
  showPublished();
  match(elements.get('proof-next').textContent, /^Checked: 1 block with a starter link\. It doesn’t block/);
});

test('starter words are no link: each is counted as what it is', () => {
  const of = (/** @type {any[]} */ ...blocks) => readerNotes(/** @type {any} */ ({ section: { blocks } }));
  deepEqual(of({ id: 'h', type: 'heading', heading: 'Write a heading', level: 1 }),
    { links: 0, words: true, unseen: 0 });
  deepEqual(of({ id: 'a', type: 'action', label: 'Find us', href: 'https://example.com/' }),
    { links: 1, words: false, unseen: 0 });
  deepEqual(of({ id: 'a', type: 'action', label: 'Name this link', href: 'https://example.com/' }),
    { links: 1, words: true, unseen: 0 });
});
