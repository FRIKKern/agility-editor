import { deepEqual, doesNotThrow, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { surfaceParity, VIDEO_LEFT_OUT } from './surface-parity-checks.js';

/** @param {object[]} blocks @param {object} [extra] */
const page = (blocks, extra = {}) => ({ id: 'story', type: 'section', blocks, ...extra });
const CLEAN = page([
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
]);
// Email shows the data: image as its description and sends the /path link as text. Terminal draws the image as a
// text stand-in and cannot fit the field badge in 80 columns. Block ids take up no space.
const LONG = 'note';
const DIFFERENT = page([
  ...CLEAN.blocks,
  { id: 'img', type: 'figure', src: 'data:image/png;base64,AAAA', alt: 'A square' },
  { id: 'a1', type: 'action', label: 'Back up', href: '/back' },
  { id: LONG, type: 'paragraph', text: 'A note.', binding: { field: 'n'.repeat(72), fallback: 'A note.' } },
]);

const STAND_IN = 'Shown as a text stand-in.';

const DESCRIBED = 'Image shown as its description. '
  + 'Choose a readable image file or give it a web address.';

test('a clean page matches Email and Terminal; a page with known differences names them by block', () => {
  deepEqual(surfaceParity(CLEAN), { email: { state: 'matches', differences: [] },
    tui: { state: 'matches', differences: [] } });
  const { email, tui } = surfaceParity(DIFFERENT);
  equal(email.state, 'differs');
  deepEqual(email.differences, [{ blockId: 'img', message: DESCRIBED },
    { blockId: 'a1', message: 'Links to /back, which only works on the website. Sent as plain text.' },
  ]);
  deepEqual(tui, { state: 'differs', differences: [{ blockId: 'img', message: STAND_IN },
    { blockId: LONG, message: 'Does not fit at 80 characters.' }] });
});

test('Terminal parity explains which Web destinations it cannot safely show at each preview width', () => {
  const section = page([
    { id: 'guide', type: 'button', label: 'Guide', href: '/guide' },
    { id: 'bidi', type: 'link', label: 'Bidi', href: '/guide\u202epath' },
    { id: 'zero-width', type: 'action', label: 'Zero width', href: '/guide\u200bpath' },
    { id: 'unsafe', type: 'action', label: 'Unsafe', href: 'javascript:alert(1)' },
  ]);
  const message = "Terminal can't safely show this link's destination.";
  for (const cols of [80, 100, 120]) {
    deepEqual(surfaceParity(section, cols).tui, { state: 'differs',
      differences: [{ blockId: 'unsafe', fix: 'href', message: 'Invalid URL. Readers won’t see it.' },
        { blockId: 'bidi', message }, { blockId: 'zero-width', message }] });
  }
});

test('the terminal counts each image it draws as a text stand-in and a video it leaves out, not a wrapped word', () => {
  const words = 'Plain words about the trail, long enough to wrap across more than one line of an 80-column terminal. '
    .repeat(6);
  deepEqual(surfaceParity(page([{ id: 'long', type: 'paragraph', text: words }])).tui,
    { state: 'matches', differences: [] }, 'reflow is not loss');
  const figures = page([...CLEAN.blocks, { id: 'map', type: 'figure', src: 'https://example.test/map.png', alt: 'Map' },
    { id: 'clip', type: 'video', src: 'https://example.test/clip.mp4' }]);
  deepEqual(surfaceParity(figures).tui, { state: 'differs',
    differences: [{ blockId: 'clip', message: VIDEO_LEFT_OUT }, { blockId: 'map', message: STAND_IN }] });
});

test('nothing to compare is "not checked yet", and a check that throws marks only its surface', () => {
  for (const nothing of [null, undefined, 'page', { type: 'section' }, page([])]) {
    equal(surfaceParity(nothing).tui.state, 'unchecked');
  }
  deepEqual(surfaceParity(null).email, { state: 'unchecked', differences: [] });
  const hostile = page([{ id: 'x', type: 'paragraph', get text() { throw new Error('boom'); } }]);
  doesNotThrow(() => surfaceParity(hostile));
  // Email reports its build error as a finding; reader words run no getter, so Terminal keeps an empty paragraph.
  deepEqual(surfaceParity(hostile), { tui: { state: 'matches', differences: [] },
    email: { state: 'differs', differences: [{ message: 'expected enumerable data properties', stops: true }],
      blocked: true } });
  // Terminal throws under 40 columns.
  const narrow = surfaceParity(CLEAN, 0);
  deepEqual(narrow.email, { state: 'matches', differences: [] });
  deepEqual(narrow.tui, { state: 'failed', differences: [] });
});
