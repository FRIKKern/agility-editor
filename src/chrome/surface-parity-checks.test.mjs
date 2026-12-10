import { deepEqual, doesNotThrow, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { instantiateTemplate } from '../core/block-templates.js';
import { planTuiFlow } from '../core/tui-flow.js';
import { createM1Page } from '../model/m1-page.js';
import { referenceFrame } from '../ops/web-placement-loss.js';
import { createSurfaceParity, proofNoteText, STACKED, surfaceParity } from './surface-parity-checks.js';
import { TUI_WIDTHS } from './tui-preview-panel.js';

/** @param {object[]} blocks @param {object} [extra] */
const page = (blocks, extra = {}) => ({ id: 'story', type: 'section', blocks, ...extra });
const CLEAN = page([
  { id: 'title', type: 'heading', heading: 'Trail guide', level: 1 },
  { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
]);
// Email shows the data: image as its description and refuses the missing anchor. Terminal draws the image as a
// text stand-in and cannot fit the field badge in 80 columns. Block ids take up no space.
const LONG = 'note';
const DIFFERENT = page([
  ...CLEAN.blocks,
  { id: 'img', type: 'figure', src: 'data:image/png;base64,AAAA', alt: 'A square' },
  { id: 'a1', type: 'action', label: 'Back up', href: '#nowhere' },
  { id: LONG, type: 'paragraph', text: 'A note.', binding: { field: 'n'.repeat(72), fallback: 'A note.' } },
]);

const STAND_IN = 'Shown as a text stand-in.';
const ART = 'Drawn as block art, coarser than on Web.';
// Email names the first block that stacks; Terminal says it once for the page and lists each group that stacks.
const STACK = 'Web placement becomes a single-column stack.';

const DESCRIBED = 'Image shown as its description: an email cannot carry an image saved inside the page. '
  + 'Give the image a web address to show it.';

test('a clean page matches Email and Terminal; a page with known differences names them by block', () => {
  deepEqual(surfaceParity(CLEAN), { email: { state: 'matches', differences: [] },
    tui: { state: 'matches', differences: [] } });
  const { email, tui } = surfaceParity(DIFFERENT);
  equal(email.state, 'differs');
  deepEqual(email.differences, [{ blockId: 'img', message: DESCRIBED },
    { blockId: 'a1', fix: 'href', message: '“Back up” links to #nowhere, which has no target in this email.'
      + ' Sent as plain text.' },
  ]);
  deepEqual(tui, { state: 'differs', differences: [{ blockId: 'img', message: STAND_IN },
    { blockId: LONG, message: 'Does not fit at 80 columns.' }] });
});

test('the same pane fails at 100 columns and fits at 120', () => {
  const id = 'n'.repeat(99);
  const section = page([{ id, type: 'paragraph', binding: { field: 'n'.repeat(90), fallback: 'A note.' } }]);
  const matches = { state: 'matches', differences: [] };
  deepEqual(surfaceParity(section, 100), { email: matches, tui: { state: 'differs',
    differences: [{ blockId: id, message: 'Does not fit at 100 columns.' }] } });
  deepEqual(surfaceParity(section, 120), { email: matches, tui: matches });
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

test('the terminal counts each image it draws as a text stand-in, but not a word wrapped to fit', () => {
  const words = 'Plain words about the trail, long enough to wrap across more than one line of an 80-column terminal. '
    .repeat(6);
  deepEqual(surfaceParity(page([{ id: 'long', type: 'paragraph', text: words }])).tui,
    { state: 'matches', differences: [] }, 'reflow is not loss');
  const figures = page([...CLEAN.blocks, { id: 'map', type: 'figure', src: 'https://example.test/map.png', alt: 'Map' },
    { id: 'clip', type: 'video', src: 'https://example.test/clip.mp4' }]);
  deepEqual(surfaceParity(figures).tui, { state: 'differs',
    differences: [{ blockId: 'map', message: STAND_IN }, { blockId: 'clip', message: STAND_IN }] });
});

test('the starting page reports the stand-in at every Terminal width, and the Web stack only at 80', () => {
  const compare = createSurfaceParity(createM1Page());
  for (const cols of TUI_WIDTHS) {
    const { tui } = compare(cols);
    deepEqual(tui, { state: 'differs', differences: [
      { blockId: 'img', message: STAND_IN }, ...(cols === 80 ? [{ message: STACKED, groups: [['p1', 'img']] }] : []),
    ] }, `${cols} columns`);
  }
});

test('at 120 columns Terminal reports art only for figures that were drawn', () => {
  const section = page([
    { id: 'start', type: 'figure', src: '/media/start-shape.png', alt: 'A triangle' },
    { id: 'missing', type: 'figure', src: '/media/missing.png', alt: 'A square' },
  ]);
  const compare = createSurfaceParity(section);
  deepEqual(compare(120).tui.differences, [
    { blockId: 'start', message: STAND_IN }, { blockId: 'missing', message: STAND_IN },
  ]);
  deepEqual(compare(120, new Set(['start'])).tui.differences, [
    { blockId: 'start', message: ART }, { blockId: 'missing', message: STAND_IN },
  ]);
});

test('a figure from another server keeps its stand-in at every width', () => {
  const section = createM1Page();
  Object.assign(section.blocks.find(({ id }) => id === 'img'), { src: 'https://images.example/shape.png' });
  for (const cols of TUI_WIDTHS) {
    deepEqual(surfaceParity(section, cols).tui.differences[0], { blockId: 'img', message: STAND_IN });
  }
});

test('side-by-side Web blocks stay columns in Email and in a wide Terminal, and stack at 80 columns', () => {
  const start = createM1Page();
  const section = structuredClone(start);
  section.blocks = section.blocks.filter(({ id }) => id === 'p1' || id === 'h1');
  for (const frame of Object.values(section.layout.frames)) {
    delete frame.places.img;
    delete frame.places.a1;
  }
  const { state, blockIds } = instantiateTemplate('metric-strip', {
    section, schema: { type: 'document', fields: [] }, doc: {},
  });
  for (const [index, id] of blockIds.entries()) {
    Object.assign(state.section.blocks.find((block) => block.id === id),
      { title: String(index + 8), text: 'Seedlings planted' });
  }
  const cases = [
    { name: 'single column', section, stacked: undefined },
    { name: 'starter', section: start, stacked: [['p1', 'img']] },
    { name: 'Metric strip', section: state.section, stacked: [blockIds] },
  ];
  for (const { name, section, stacked } of cases) {
    const at80 = stacked ? [{ message: STACKED, groups: stacked }] : [];
    const { email, tui } = surfaceParity(section, 80);
    deepEqual(email.differences.filter(({ message }) => message === STACK), [], `${name} in Email`);
    deepEqual(tui.differences.filter(({ message }) => message === STACKED), at80, `${name} in Terminal at 80`);
    for (const cols of [100, 120]) {
      const wide = surfaceParity(section, cols).tui;
      deepEqual(wide.differences.filter(({ message }) => message !== STAND_IN), [], `${name} in Terminal at ${cols}`);
    }
  }
});

test('a row too narrow to split still reports the stack in both surfaces', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const places = Object.fromEntries(ids.map((id, i) => [id, { area: [1, 1 + 4 * i, 3, 5 + 4 * i] }]));
  const narrow = { type: 'section', id: 's', blocks: ids.map((id) => ({ id, type: 'paragraph', text: id })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true, places } }, relations: [] } };
  for (const cols of [80, 120]) {
    const { email, tui } = surfaceParity(narrow, cols);
    deepEqual(email.differences.filter(({ message }) => message === STACK), [{ blockId: 'a', message: STACK }]);
    deepEqual(tui.differences.filter(({ message }) => message === STACKED), [{ message: STACKED, groups: [ids] }]);
  }
});

test('the terminal is compared with the Web reference frame, or block order without a placed layout', () => {
  const start = createM1Page();
  equal(referenceFrame(start), 'wide');
  equal(planTuiFlow(/** @type {any} */ (start)).frame, 'wide', 'the frame transformWebToTui projects by default');
  const placed = (/** @type {unknown} */ frames) => ({ ...CLEAN, layout: { mode: 'place', frames } });
  for (const unplaced of [CLEAN, placed(undefined), placed(1), placed({ wide: { cols: 24 } }), null]) {
    equal(referenceFrame(unplaced), undefined);
  }
  equal(planTuiFlow(/** @type {any} */ (CLEAN)).frame, null);
});

test('nothing to compare is "not checked yet", and a check that throws marks only its surface', () => {
  for (const nothing of [null, undefined, 'page', { type: 'section' }, page([])]) {
    equal(surfaceParity(nothing).tui.state, 'unchecked');
  }
  deepEqual(surfaceParity(null).email, { state: 'unchecked', differences: [] });
  const hostile = page([{ id: 'x', type: 'paragraph', get text() { throw new Error('boom'); } }]);
  doesNotThrow(() => surfaceParity(hostile));
  // The Email preview reports its own build error as a finding, as its panel does; the Terminal check throws.
  deepEqual(surfaceParity(hostile), { tui: { state: 'failed', differences: [] },
    email: { state: 'differs', differences: [{ message: 'expected enumerable data properties' }], blocked: true } });
});

const GAP = 'No picture yet. Readers won’t see it.';

test('an empty item in a column band is left out, and its partner reads as a plain stack in Email and Terminal', () => {
  const start = createM1Page();
  Object.assign(start.blocks[2], { src: '/favicon.svg' });
  Object.assign(start.blocks[3], { href: 'https://example.test/guide' });
  const { state, blockIds } = instantiateTemplate('split-feature',
    { section: start, schema: { type: 'document', fields: [] }, doc: {} }, { frame: 'wide' });
  const [title, detail, media] = blockIds;
  Object.assign(state.section.blocks.find(({ id }) => id === title), { heading: 'Trail notices' });
  Object.assign(state.section.blocks.find(({ id }) => id === detail), { text: 'Bring a map for the detour.' });
  for (const cols of TUI_WIDTHS) {
    const { email, tui } = surfaceParity(state.section, cols);
    const missed = { blockId: media, message: GAP };
    deepEqual(email.differences, [missed], `Email at ${cols}`);
    deepEqual(tui.differences[0], missed, `Terminal at ${cols}`);
    // The title and detail no longer share a row with anything, so they lose no Web placement.
    deepEqual(tui.differences.filter(({ blockId }) => blockIds.includes(blockId ?? '')), [missed], `${cols}`);
  }
});

test('the proof note names what readers miss, each in a sentence of its own, before the surface counts', () => {
  const section = page([...CLEAN.blocks, { id: 'empty', type: 'figure', caption: 'A study' },
    { id: 'cta', type: 'action', label: 'Go', binding: { field: 'cta' } }]);
  const parity = createSurfaceParity(section, [{ name: 'cta', title: 'Guide URL' }])(120);
  const missing = '“A study” has no picture yet. Readers won’t see it.\n'
    + 'Guide URL has no value yet. Readers won’t see it.';
  equal(proofNoteText(parity, 120), missing);
  const withDifferences = createSurfaceParity(page([...section.blocks, ...DIFFERENT.blocks.slice(2)]),
    [{ name: 'cta', title: 'Guide URL' }])(80);
  equal(proofNoteText(withDifferences, 80), missing
    + '\nEmail shows 2 other differences and Terminal shows 2 other differences at 80 columns.\n'
    + 'This doesn’t block publishing. See the Email and Terminal previews.');
  equal(proofNoteText(createSurfaceParity(CLEAN)(80), 80), '');
  // A page whose every block readers miss still says so, and builds no email.
  const empty = createSurfaceParity(page([{ id: 'img', type: 'figure' }]))(80);
  deepEqual([empty.email, empty.tui].map(({ state, differences }) => [state, differences.length]),
    [['differs', 1], ['differs', 1]]);
});
