// Web keeps a nested block as it is stored only when it draws the type itself and no field fills it, whatever key it
// stands under. A film, an older block, one of a type nobody knows and one a field fills are put under every key of
// every type: the keys and the types come from the contracts and the examples, with one key nobody has heard of.
// Nothing that is not for readers is in the HTML, attributes included. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockHtml } from '../src/canvas/page-render.js';
import { OLDER_TYPES } from '../src/model/content-fields.js';
import { liveReaderBlock } from '../src/model/reader-words.js';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { hiddenParts } from '../src/model/unknown-blocks.js';
import { EXAMPLES } from '../test-support/old-types.mjs';

const NOTE = 'Ask legal before we publish this', run = [{ type: 'text', value: NOTE }];
const TYPES = [...new Set([...Object.keys(TYPE_CONTRACTS), ...OLDER_TYPES, 'custom', 'field-bound'])];
/** Every key a stored block has, at any level. @param {any} value @returns {string[]} */
const keysIn = (value) => !value || typeof value !== 'object' ? []
  : [...(Array.isArray(value) ? [] : Object.keys(value)), ...Object.values(value).flatMap(keysIn)];
/** Not places for a block: what it is, how a run looks, and which field fills it. */
const ASIDE = ['type', 'id', 'marks', 'binding'];
const KEYS = [...new Set([...Object.values(TYPE_CONTRACTS).flatMap(({ fields }) => fields.flatMap((field) =>
  field.split('.'))), ...Object.values(EXAMPLES).flatMap(({ block }) => keysIn(block)), 'alt', 'name', 'inline', 'runs',
'options', 'neverHeardOf'])].filter((key) => !ASIDE.includes(key));
/** A record here is a row of the outer block, whatever its own type says (old-types-ordinary.test.mjs). */
const ROWS = ['items', 'rows', 'questions', 'options', 'steps', 'tabs', 'nodes', 'bars', 'series', 'params', 'notes',
  'columns', 'submit'];
const named = Object.fromEntries(['heading', 'text', 'label', 'title', 'name', 'caption', 'alt', 'content', 'inline']
  .map((key) => [key, NOTE]));
const film = { type: 'video', src: 'https://example.com/a.mp4', ...named, runs: run, children: run };
const older = { type: 'bar-chart', bars: [{ label: 'One', value: 1 }], inline: NOTE, runs: run, internalNote: NOTE };
const unknown = { type: 'x-odd', ...named, runs: run, children: run };
const filled = { type: 'hero', ...named, slots: { title: NOTE, body: NOTE }, binding: { field: 'lead',
  fallback: 'Fallback' } };

/** The block as the page and /live draw it. @param {any} block @param {Record<string, unknown>} [values] */
function drawn(block, values = {}) {
  const shown = liveReaderBlock({ ...block, id: 'old' }, [], values);
  return shown ? blockHtml(shown, [], new Set()) : '';
}
/** What an outer block needs before its label is read: nothing of its own that has words. @param {string} type */
const outer = (type) => type === 'table' ? { type, rows: [['Row']] } : { type };
const FORMS = { 'by itself': (/** @type {any} */ x) => x, 'in a list': (/** @type {any} */ x) => [x],
  'in a list in a list': (/** @type {any} */ x) => [[x]] };

for (const [what, inner] of Object.entries({ 'a film': film, 'an older block': older, 'an unknown block': unknown })) {
  test(`${what} under any key of any type gives readers nothing internal`, () => {
    const failed = [];
    for (const type of TYPES) {
      for (const key of KEYS) {
        for (const [form, put] of Object.entries(FORMS)) {
          const row = ROWS.includes(key) && !(type === 'table' && key === 'columns') && form !== 'in a list in a list';
          if (row && inner === unknown) continue;
          const block = { ...outer(type), [key]: put(inner) };
          for (const held of [block, { type: 'section', blocks: [block] }, { type: 'doc', blocks: [block] }]) {
            const html = drawn(held), at = html.search(/legal|x-odd/);
            if (at >= 0) failed.push(`${type}.${key} ${form}: ${html.slice(Math.max(0, at - 70), at + 20)}`);
          }
        }
      }
    }
    assert.deepEqual(failed.slice(0, 15), [], `${failed.length} fail`);
  });
}

test('in a section, a block a field fills shows its value alone under any key of any type', () => {
  const failed = [];
  for (const type of TYPES) {
    for (const key of KEYS) {
      for (const [form, put] of Object.entries(FORMS)) {
        const held = { type: 'section', blocks: [{ ...outer(type), [key]: put(filled) }] };
        for (const [lead, wrong] of [['Live words', /legal|Fallback/], ['', /legal|Fallback/], [undefined, /legal/]]) {
          const html = drawn(held, lead === undefined ? {} : { lead }), at = html.search(wrong);
          if (at >= 0) failed.push(`${type}.${key} ${form}, ${lead}: ${html.slice(Math.max(0, at - 70), at + 20)}`);
        }
      }
    }
  }
  assert.deepEqual(failed.slice(0, 15), [], `${failed.length} fail`);
});

test('Check page names a block of a type nobody knows under any key', () => {
  const failed = TYPES.flatMap((type) => KEYS.flatMap((key) => Object.entries(FORMS).flatMap(([form, put]) => {
    const row = ROWS.includes(key) && !(type === 'table' && key === 'columns') && form !== 'in a list in a list';
    const { parts } = hiddenParts({ ...outer(type), [key]: put(unknown) });
    const named = row || parts.some((part) => part.type === 'x-odd' && part.at.startsWith(key));
    return named ? [] : [`${type}.${key} ${form}`];
  })));
  assert.deepEqual(failed.slice(0, 15), [], `${failed.length} fail`);
});

test('the places a review found', () => {
  const cut = { type: 'video', text: NOTE, src: 'https://example.com/a.mp4' }, odd = { type: 'x-odd', text: NOTE };
  const chart = { type: 'bar-chart', bars: [{ label: 'One', value: 1 }], inline: NOTE };
  const picture = (/** @type {any} */ alt) =>
    ({ type: 'card', slots: { media: { src: 'https://example.com/a.png', alt } } });
  const hero = { type: 'hero', heading: NOTE, binding: { field: 'lead', fallback: 'Fallback' } };
  const inside = (/** @type {any} */ block) => ({ type: 'section', blocks: [block] });
  const words = (/** @type {any} */ block) => ({ type: 'doc', blocks: [block] });
  const label = { ...chart, label: NOTE };
  for (const block of [words({ type: 'table', columns: [cut, odd, label], rows: [[cut, odd, label]] }),
    words(picture(cut)), words(picture(odd)), words({ type: 'card', slots: { title: 'A', media: cut } }),
    words({ type: 'figure', child: { ...cut, alt: NOTE, caption: NOTE } }),
    words({ type: 'figure', src: 'https://example.com/a.png', content: { ...odd, alt: NOTE, caption: NOTE } }),
    { type: 'table', columns: [cut], rows: [['Row']] }, picture(cut), { type: 'card', name: cut },
    inside({ type: 'table', columns: [chart, odd], rows: [['A', 'B']] }), inside(picture(odd)),
    inside({ type: 'paragraph', text: { inline: [cut, odd] } }),
    inside({ type: 'paragraph', text: { runs: [cut, odd] } }),
    inside({ type: 'paragraph', text: { inline: [hero] } }), inside({ type: 'card', name: hero }),
    inside(picture(hero))]) {
    for (const lead of ['', 'Live words']) assert.doesNotMatch(drawn(block, { lead }), /legal|Fallback/);
  }
  const html = drawn({ type: 'table', columns: [{ label: 'Price' }, 'Size'], rows: [['1', '2']] });
  assert.match(html, /<th[^>]*>Price<[^]*<th[^>]*>Size</, 'header cells as before');
});

test('a note a field fills shows its value without what was stored in its body', () => {
  const note = { type: 'note', label: 'Note', text: NOTE, slots: { body: NOTE }, binding: { field: 'lead' } };
  assert.match(drawn(note, { lead: 'Live words' }), /Note: Live words/);
  assert.doesNotMatch(drawn(note, { lead: 'Live words' }), /legal/);
});
