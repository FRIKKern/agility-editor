import { deepEqual, ok } from 'node:assert/strict';
import test from 'node:test';
import { readerProofNotes, renderLive } from '../scripts/lib/dev-live-page.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { noHeadingWarnings } from '../src/model/reader-words.js';
import { ownPage } from '../test-support/own-page.mjs';

const fields = [{ name: 'title', title: 'Trip title', type: 'text' }];
const advice = ['Trip title is empty, so the live page has no heading. Fill it in.'];

for (const fallback of [undefined, 'Bus ride']) {
  test(`Check page names the stored empty field ${fallback ? 'with' : 'without'} a fallback`, async (t) => {
    const section = createM1Page();
    section.blocks[0].binding = { field: 'title', ...fallback && { fallback } };
    const { s, press, byId } = await ownPage(t, section, { fields, values: { title: '' } }, { header: true });
    s.hold = false;
    const diffs = [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 }));
    t.mock.method(globalThis, 'fetch', async (path, init) => path === '/api/proof'
      ? Response.json({ bundle: { rev: s.page.rev, status: 'pass', laws: [], diffs },
        ...readerProofNotes(s.page, [], false) }) : s.fetch(path, init));
    ok(!/<h[1-6]/.test(renderLive(s.page, 'wide', '')));
    ok(await press(byId('check')));
    deepEqual([...byId('proof-issues').children].map((row) => row.firstChild?.textContent), advice);
  });
}

test('an app can distinguish an empty heading field from an unset one', () => {
  const { blocks } = createM1Page();
  blocks[0].binding = { field: 'title' };
  deepEqual(noHeadingWarnings(blocks, fields, {}),
    ['Trip title has no value yet, so the live page has no heading. Give it a fallback.']);
  deepEqual(noHeadingWarnings(blocks, fields, { title: '' }), advice);
  deepEqual(noHeadingWarnings(blocks, fields, { title: 'Rail trip' }), []);
});

test('a shared title needs the field path, and another visible heading needs no warning', () => {
  const { blocks } = createM1Page();
  const titles = [...fields, { name: 'trip.name', title: 'Trip title' }];
  blocks[0].binding = { field: 'trip.name', fallback: 'Bus ride' };
  const values = { trip: { name: '  ' } };
  deepEqual(noHeadingWarnings(blocks, titles, values),
    ['Trip title (trip.name) is empty, so the live page has no heading. Fill it in.']);
  blocks.push({ id: 'next', type: 'heading', heading: 'By train' });
  deepEqual(noHeadingWarnings(blocks, titles, values), []);
  deepEqual(noHeadingWarnings(blocks.slice(0, 1), titles, {}), []);
});

test('when the only block is omitted, the section title can supply the heading', () => {
  const section = createM1Page();
  section.blocks = [{ id: 'h1', type: 'heading', binding: { field: 'title' } }];
  const page = { section, fields, values: { title: '' } };
  ok(!/<h[1-6]/.test(renderLive(page, 'wide', '')));
  deepEqual(readerProofNotes(page, [], false).headingWarnings, advice);
  section.title = 'Train times';
  ok(renderLive(page, 'wide', '').includes('>Train times</h1>'));
  deepEqual(readerProofNotes(page, [], false).headingWarnings, []);
});
