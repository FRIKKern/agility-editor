// Where a figure is from (`source` on key figures, timelines and comparisons): an address is a link, words stand as
// they are written, and only a value that is nothing but an internal reference is kept from readers. The one place
// where the value decides. A step's `source` says where to look and always stands. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderPageShape } from '../src/canvas/page-render.js';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { emailOf, missing, pageOf, SURFACES } from '../test-support/old-types.mjs';

const figure = { label: 'Kept', value: '3' }, moment = { title: 'Kept', value: '3' };
const pair = { label: 'Kept', valueA: '1', valueB: '2' };
/** A block with a source in each place one can stand. @type {Record<string, (source: string) => any>} */
const PLACES = {
  stat: (source) => ({ type: 'stat', ...figure, source }),
  stats: (source) => ({ type: 'stats', items: [{ ...figure, source }] }),
  'stats, for all': (source) => ({ type: 'stats', items: [figure], sourceDefault: source }),
  'stat-grid': (source) => ({ type: 'stat-grid', items: [{ ...figure, source }] }),
  lineage: (source) => ({ type: 'lineage', nodes: [{ ...moment, source }] }),
  'lineage, for all': (source) => ({ type: 'lineage', nodes: [moment], sourceDefault: source }),
  duel: (source) => ({ type: 'duel', rows: [{ ...pair, source }] }),
  'duel, for all': (source) => ({ type: 'duel', rows: [pair], source }),
  'duel, by default': (source) => ({ type: 'duel', rows: [pair], sourceDefault: source }),
};
const WORDS = ['Statistics Norway, 2026', 'Source: board meeting', 'Ch. 3:12', 'Task: 12 of 40', 'paper: Nature 2026',
  'queue.ex:42', 'the commit log', '/reports/2026', 'first_last@example.com', 'ftp://example.com/a'];
const REFERENCES = ['commit:591fdcd53', 'task:jdf-bl-historiene', ' paper:scaffy-benchmark '];

for (const [place, make] of Object.entries(PLACES)) {
  test(`${place}: an address is a link, words stand, a reference reaches the author alone`, () => {
    for (const [surface, draw] of Object.entries(SURFACES)) {
      for (const source of WORDS) {
        const text = draw(pageOf(make(source)));
        assert.deepEqual(missing(text, [source]), [], `${source} on ${surface}: ${text}`);
        assert.doesNotMatch(text, /Source: Source:/);
      }
      const linked = draw(pageOf(make('https://example.com/a')));
      assert.match(linked, /Source: example\.com\/a/, surface);
      for (const source of REFERENCES) {
        const text = draw(pageOf(make(source)));
        assert.match(text, /Kept/, surface);
        if (surface === 'editor') assert.match(text, new RegExp(`source\\w*: ${source.trim()}`, 'i'));
        else assert.doesNotMatch(text, /commit|task|paper|Source/, `${source} on ${surface}`);
      }
    }
    const page = pageOf(make('https://example.com/a'));
    for (const html of [renderPageShape(page).html, emailOf(page)]) {
      const { document } = new JSDOM(html).window;
      const links = [...document.querySelectorAll('[data-block=old] a, [data-block-id=old] a')];
      assert.deepEqual(links.map((a) => a.getAttribute('href')), ['https://example.com/a']);
    }
    for (const source of [...WORDS, ...REFERENCES]) {
      const { hidden = [] } = createSurfaceParity(pageOf(make(source)).sections[0])();
      assert.equal(hidden.length, REFERENCES.includes(source) ? 1 : 0, source);
      if (hidden.length) assert.match(hidden[0].message, /^Readers won’t see “[^”]*source\w*” in “.+”\.$/i);
    }
  });
}

test('a step’s source is content, whatever it looks like', () => {
  const step = { kind: 'emit', title: 'Transform' };
  for (const source of [...WORDS, ...REFERENCES, 's3://bucket/key']) {
    for (const block of [{ type: 'stage', ...step, source }, { type: 'pipeline', nodes: [{ ...step, source }] }]) {
      for (const [surface, draw] of Object.entries(SURFACES)) {
        const text = draw(pageOf(block));
        assert.deepEqual(missing(text, ['emit', 'Transform', source]), [], `${source} on ${surface}: ${text}`);
      }
      assert.deepEqual(createSurfaceParity(pageOf(block).sections[0])().hidden, []);
    }
  }
});
