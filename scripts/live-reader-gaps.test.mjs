// What the live page writes for a block readers miss (`readerGap`): an empty grid cell, so its track collapses as an
// empty block's does, with no placeholder, caption, stored words or id. The canvas keeps the placeholder.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { readerProofNotes, renderLive } from './lib/dev-live-page.mjs';

const CELL = '<div data-slot="agility-block"></div>';

/** The page's cells, in block order. @param {any} section @param {any[]} [fields] */
function cells(section, fields = []) {
  const html = renderLive({ section, fields }, 'wide', '');
  return [...html.matchAll(/<div data-slot="agility-block">(.*?)<\/div>\n/gs)].map(([cell]) => cell.trim());
}

test('a bound heading with no value and an image with no source leave empty cells; the rest are drawn', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title' };
  delete section.blocks[2].src;
  const drawn = cells(section, [{ name: 'title', title: 'Page title' }]);
  equal(drawn.length, section.blocks.length, 'each block keeps its cell, so the grid keeps its places');
  equal(drawn[0], CELL);
  equal(drawn[2], CELL);
  ok(drawn[1].includes('Start with a shape') && drawn[3].includes('Return to the top'), drawn.join('\n'));
  const page = drawn.join('\n');
  for (const words of ['no value yet', 'No image yet', 'Welcome', 'A study in simple shapes.', 'data-block="h1"']) {
    ok(!page.includes(words), words);
  }
});

test('a value-less binding with a fallback, and an image with a source, are drawn as before', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title', fallback: 'Welcome back' };
  const drawn = cells(section);
  ok(drawn[0].includes('Welcome back') && drawn[2].includes('<img data-block="img"'), drawn.join('\n'));
  ok(!drawn.includes(CELL));
});

test('the proof counts blank blocks and tracks videos separately', () => {
  const section = createM1Page();
  section.blocks.push({ id: 'blank', type: 'paragraph' }, { id: 'clip', type: 'video', title: 'A walk' });
  deepEqual(readerProofNotes({ section }, [], false), { omitted: 2, videoOmitted: 1, headingWarnings: [] });
});

test('the proof names an omitted heading between two measured levels', () => {
  const section = createM1Page();
  section.blocks.push(
    { id: 'h2', type: 'heading', level: 2, heading: 'Feature title', binding: { field: 'feature', fallback: '' } },
    { id: 'h3', type: 'heading', level: 3, heading: 'Feature details' },
  );
  const fields = [{ name: 'feature', title: 'Feature title' }];
  const first = { id: 'h1', kind: 'heading', level: 1 };
  const third = { id: 'h3', kind: 'heading', level: 3 };
  deepEqual(readerProofNotes({ section, fields }, [first, third], true), {
    omitted: 1,
    videoOmitted: 0,
    headingWarnings: ['Feature title has no value yet, so readers’ headings jump from level 1 to level 3. '
      + 'Give it a fallback.'],
  });
  section.blocks.splice(-1, 0, { id: 'next', type: 'heading', level: 2, heading: 'Next feature' });
  section.blocks.at(-1).level = 4;
  const second = { id: 'next', kind: 'heading', level: 2 };
  deepEqual(readerProofNotes({ section, fields }, [first, second, { ...third, level: 4 }], true),
    { omitted: 1, videoOmitted: 0, headingWarnings: [] }, 'a later skip cannot be attributed to the earlier omission');
});

// The Hero is the page's only heading. When readers miss it the live page has no heading at all, and no later heading
// skips a level, so only this warning says so. What readers get is read from the live page itself.
test('the proof warns when the page’s only heading is missing or blank, and not once it shows', () => {
  const fields = [{ name: 'title', title: 'Page title' }];
  const notes = (/** @type {(h1: any) => void} */ edit) => {
    const section = createM1Page();
    edit(section.blocks[0]);
    ok(!/<h[1-6]/.test(renderLive({ section, fields }, 'wide', '')), 'readers get no heading');
    return readerProofNotes({ section, fields }, [], false);
  };
  const bound = ['Page title has no value yet, so the live page has no heading. Give it a fallback.'];
  // (a) missing: filled from a field with no value and no fallback
  deepEqual(notes((h1) => { h1.binding = { field: 'title' }; }),
    { omitted: 1, videoOmitted: 0, headingWarnings: bound });
  // (b) empty or only whitespace: a blank fallback, or its own words blank
  for (const fallback of ['', ' \t ']) {
    deepEqual(notes((h1) => { h1.binding = { field: 'title', fallback }; }).headingWarnings, bound, `“${fallback}”`);
  }
  for (const heading of ['', '   ']) {
    deepEqual(notes((h1) => { h1.heading = heading; }).headingWarnings,
      ['The heading has no words yet, so the live page has no heading. Give it words.'], `“${heading}”`);
  }
  // (c) a heading readers see: no warning
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title', fallback: 'Welcome back' };
  ok(renderLive({ section, fields }, 'wide', '').includes('>Welcome back</h1>'));
  deepEqual(readerProofNotes({ section, fields }, [{ id: 'h1', kind: 'heading', level: 1 }], false).headingWarnings,
    []);
  // A page that never had a heading, and one whose every block is left out (its empty page says so), don't warn.
  section.blocks.shift();
  deepEqual(readerProofNotes({ section, fields }, [], false), { omitted: 0, videoOmitted: 0, headingWarnings: [] });
  const empty = { ...createM1Page(), blocks: [{ id: 'h1', type: 'heading', level: 1, binding: { field: 'title' } }] };
  deepEqual(readerProofNotes({ section: empty, fields }, [], false).headingWarnings, []);
});

test('a page of reader gaps keeps its section title and shows a reader message', () => {
  const section = createM1Page();
  section.title = 'Field notes & sketches';
  section.blocks[0].binding = { field: 'title' };
  section.blocks[1].text = '  ';
  delete section.blocks[2].src;
  section.blocks.pop();

  const html = renderLive({ section }, undefined, '');
  ok(html.includes('<h1 dir="auto">Field notes &amp; sketches</h1>'), 'the section title survives with escaped text');
  ok(html.includes('This page has nothing to show yet.'), 'readers get a message');
  ok(!html.includes('data-slot="agility-block"'), 'the empty grid is replaced');

  delete section.title;
  section.heading = 'Field notes';
  ok(renderLive({ section }, undefined, '').includes('<h1 dir="auto">Field notes</h1>'));
  delete section.heading;
  const untitled = renderLive({ section }, undefined, '');
  ok(!untitled.includes('<h1>'), 'an untitled section has no invented heading');
  ok(untitled.includes('This page has nothing to show yet.'));
});
