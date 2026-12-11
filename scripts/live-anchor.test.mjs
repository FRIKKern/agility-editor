import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { proofNoteText } from '../src/chrome/surface-parity-words.js';
import { readerState } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const DEAD = '“See the specs” links to #specs, but no heading on this page has that link target.';

/** @param {object[]} blocks */
const page = (blocks) => {
  const { layout } = createM1Page();
  for (const frame of Object.values(layout.frames)) frame.places = {};
  return { id: 'prod', type: 'section', blocks, layout };
};
const title = { id: 'title', type: 'heading', level: 1, heading: 'Lumen Desk Lamp' };
const specs = { id: 'p-specs', type: 'heading', level: 2, heading: 'Specifications', anchor: 'specs' };
const see = { id: 'see', type: 'action', label: 'See the specs', href: '#specs' };

test('/live gives a heading its link target as its id, so an Action’s #name reaches it', async (t) => {
  const server = await startDevServer(0);
  t.after(() => server.close());
  const { window } = new JSDOM('');
  t.after(() => window.close());
  const live = async (blocks) => {
    const saved = await fetch(new URL('/api/draft', server.url), {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ section: page(blocks) }),
    });
    equal(saved.status, 200);
    const html = await (await fetch(new URL('/live', server.url))).text();
    return new window.DOMParser().parseFromString(html, 'text/html');
  };
  const linked = await live([title, see, specs]);
  equal(linked.querySelector('a[data-block="see"]').getAttribute('href'), '#specs');
  equal(linked.getElementById('specs')?.outerHTML.startsWith('<h2 data-block="p-specs" id="specs"'), true);
  equal(linked.querySelector('[data-block="title"]').hasAttribute('id'), false, 'no link target, no id');

  const twice = await live([title, see, specs, { ...specs, id: 'twin', heading: 'More specs' }]);
  equal(twice.querySelectorAll('[id="specs"]').length, 0, 'a shared name marks neither heading');
  const own = await live([title, { ...specs, anchor: 'prod' }]);
  equal(own.querySelectorAll('[id="prod"]').length, 1, 'the page keeps its own id');
});

test('a link to a removed heading is listed in Email, in Terminal and on the Check page', () => {
  const kept = page([title, see, specs]);
  const parity = createSurfaceParity(kept)();
  deepEqual([parity.email.differences, parity.tui.differences, proofNoteText(parity, 80)], [[], [], '']);
  const { html } = inspectSection(kept, undefined, kept.blocks);
  const mail = new JSDOM(html).window.document;
  equal(mail.querySelector('td[data-block-id="p-specs"]').id, 'specs');
  equal(mail.querySelector('a[href="#specs"]')?.textContent, 'See the specs');

  const removed = page([title, see]);
  const gone = createSurfaceParity(removed)();
  deepEqual(gone.email.differences, [{ blockId: 'see', fix: 'href',
    message: '“See the specs” links to #specs, which has no target in this email. Sent as plain text.' }]);
  deepEqual(gone.tui.differences, [{ blockId: 'see', message: DEAD, fix: 'href' }]);
  ok(proofNoteText(gone, 80).startsWith(`Action ${DEAD}\n`), proofNoteText(gone, 80));
  // A heading readers miss takes its link target with it.
  const unbound = { ...specs, heading: undefined, binding: { field: 'specsTitle' } };
  const missed = page([title, see, unbound]);
  ok(readerState(/** @type {any} */ (missed)).gaps.length);
  deepEqual(createSurfaceParity(missed)().tui.differences.filter(({ blockId }) => blockId === 'see'),
    [{ blockId: 'see', message: DEAD, fix: 'href' }]);
});
