// An older type shows readers its content fields (src/model/content-fields.js) and no other field that Web didn't show
// before: a note somebody left on the block, on a row or on a run in it stays out of every surface, and the example's
// own words are all still there. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { OLDER_TYPES } from '../src/model/content-fields.js';
import { emailOf, EXAMPLES, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

const NOTE = 'Ask legal before we publish this', run = [{ type: 'text', value: NOTE }];
/** Names a note goes by, and other ways to hold one. */
const LEFT = { internalNote: NOTE, note: NOTE, comment: run, comments: [NOTE], remark: { text: NOTE }, status: NOTE,
  description: NOTE, author: NOTE, summaryForEditors: { blocks: [{ type: 'paragraph', text: NOTE }] } };

/** The block with a note on it and on each record in it, where no field of that name is there already.
 * @param {any} value @param {string | undefined} type @returns {any} */
function noted(value, type) {
  if (Array.isArray(value)) return value.map((item) => noted(item, type));
  if (!value || typeof value !== 'object') return value;
  // A gauge has a note that is content.
  const { note, ...rest } = LEFT, left = type === 'gauge-list' && 'value' in value ? rest : { note, ...rest };
  return { ...left, ...Object.fromEntries(Object.entries(value).map(([key, each]) =>
    [key, noted(each, value.type ?? type)])) };
}

/** Everything a reader gets, tags and attributes too, and the two exports. @param {any} page */
function readers(page) {
  const exported = buildSurfaceExport(page.sections[0], /** @type {any} */ ({ doc: {},
    schema: { type: 'page', fields: [] }, emailTheme: { ink: [20, 20, 20], paper: [255, 255, 255] } }));
  return { 'published page': renderPageShape(page).html, email: emailOf(page), terminal: SURFACES.terminal(page),
    '/live': renderLive({ ...page, section: page.sections[0] }, 'wide', []),
    'email, text part': SURFACES['email, text part'](page),
    // The export takes no section in a section, as before.
    'the export, email': exported.email.html ?? '', 'the export, terminal': exported.tui.frame ?? '' };
}

test('every older type has an example here, or is named', () => {
  assert.deepEqual(OLDER_TYPES.filter((type) => !EXAMPLES[type]), ['audio']);
});

for (const type of [...OLDER_TYPES, 'card', 'code', 'columns', 'expandable', 'eyebrow', 'figure', 'image', 'pullquote',
  'steps', 'table', 'tabs', 'toc', 'list', 'callout', 'cards']) {
  test(`${type}: a note in a field that is no content reaches no reader`, () => {
    const { block, words } = EXAMPLES[type] ?? { block: { type, src: 'https://example.com/a.mp3' }, words: [] };
    const page = pageOf(noted(block, type));
    const shown = readers(page);
    for (const [surface, text] of Object.entries(shown)) {
      assert.equal(typeof text, 'string', surface);
      assert.doesNotMatch(text, /legal|publish this/, surface);
    }
    for (const [surface, draw] of Object.entries(SURFACES)) {
      assert.deepEqual(missing(draw(page), words), [], `${surface} still has the example’s words`);
    }
  });
}

test('a chart’s point and a choice show their content alone', () => {
  const chart = { type: 'chart', caption: 'Kept',
    series: [{ label: 'S', points: [{ y: 7, text: NOTE }, { text: NOTE }] }] };
  const form = { type: 'form', title: 'Kept', questions: [{ prompt: 'Pick', options: [{ value: 'a', text: NOTE }] }] };
  for (const block of [chart, form, { type: 'section', blocks: [form] }]) {
    for (const [surface, text] of Object.entries(readers(pageOf(block)))) {
      if (!text) continue;
      assert.match(text, /Kept/, surface);
      assert.doesNotMatch(text, /legal/, surface);
    }
  }
});

test('a name Web showed before for an older type is still there', () => {
  for (const name of ['label', 'title', 'name', 'heading', 'text']) {
    const page = pageOf({ type: 'bar-chart', [name]: 'Kept', bars: [{ label: 'One', value: 1 }] });
    for (const [surface, draw] of Object.entries(SURFACES)) assert.match(draw(page), /Kept\n?One: 1/, surface);
  }
});
