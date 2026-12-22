// One block shown as plain words reads and writes within fixed limits, says so when it was cut, and never holds the
// page up or takes the other blocks with it. Pure Node and jsdom, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readerBlock, webBlock } from '../src/model/plain-block.js';
import { pageOf, SURFACES } from '../test-support/old-types.mjs';

const SURFACE_LIST = Object.entries(SURFACES);
const inline = (/** @type {string} */ value) => [{ type: 'text', value }];

test('long words are never cut without a line that says so', () => {
  const long = 'word '.repeat(30000);
  for (const block of [{ type: 'paragraph', content: inline(long) }, { type: 'ingress', content: inline(long) },
    { type: 'quote', content: inline(long) }, { type: 'cards', items: [{ title: 'One', text: inline(long) }] }]) {
    for (const surface of ['email', 'terminal']) {
      const text = SURFACES[surface](pageOf(block)), whole = text.split('word').length > 30000;
      assert.ok(whole || text.includes('The rest is too long to show here.'), `${block.type} on ${surface}`);
    }
  }
});

test('one block reads no more than its budget, whatever it holds', () => {
  let reads = 0;
  const million = new Proxy([], { getOwnPropertyDescriptor(target, key) {
    reads++;
    if (key === 'length') return { value: 1e6, writable: true, enumerable: false, configurable: false };
    return { value: { label: `Row ${String(key)}`, value: 1 }, enumerable: true, configurable: true, writable: true };
  }, ownKeys: () => [...Array.from({ length: 1e6 }, (_, i) => `${i}`), 'length'] });
  for (const make of [webBlock, readerBlock]) {
    for (const block of [{ type: 'bar-chart', bars: million }, { type: 'x-odd', items: million },
      { type: 'section', blocks: million }, { type: 'table', rows: million }, { type: 'list', items: million }]) {
      reads = 0;
      make(block);
      // Some 250,000 values to find what is unknown, and 20,000 to read the words.
      assert.ok(reads < 600000, `${block.type}: ${reads} reads`);
    }
  }
  const started = performance.now();
  const lines = 'x\n'.repeat(8e6);
  for (const make of [webBlock, readerBlock]) {
    assert.match(JSON.stringify(make({ type: 'diff', file: 'a.js', diff: lines })), /too long/);
    assert.match(JSON.stringify(make({ type: 'note', text: 'a_'.repeat(5e6) })), /too long/);
  }
  const took = performance.now() - started;
  assert.ok(took < 3000, `${Math.round(took)} ms for text that is mostly not shown`);
});

test('a source keeps to the same limits as every other text', () => {
  const long = `https://example.com/${'a'.repeat(300000)}`;
  const nodes = [{ title: 'One', source: 'https://example.com/\u202egnp.exe' },
    { title: 'Two', source: ' https://example.com/two' }, { title: 'Three', source: long }];
  for (const make of [webBlock, readerBlock]) {
    const out = JSON.stringify(make({ type: 'lineage', nodes }));
    assert.ok(out.length < 120000, `${out.length} characters`);
    // An address with a character a reader can't see is words, not a link.
    assert.doesNotMatch(out, /\u202e|\\u202e|href":"[^"]*gnp/);
    assert.match(out, /Three/);
    // Nothing is written after the reading has stopped.
    const after = JSON.stringify(make({ type: 'lineage', nodes: [{ title: 'word '.repeat(30000),
      source: 'https://example.com/after' }] }));
    assert.doesNotMatch(after, /example\.com\/after/);
  }
});

test('a rich value with very many nodes is asked no more than its budget', () => {
  let reads = 0;
  const node = () => new Proxy({ type: 'text', text: 'word ' }, { ownKeys(target) {
    reads++;
    return Reflect.ownKeys(target);
  } });
  readerBlock({ type: 'quote', content: Array(4000).fill(Array.from({ length: 400 }, node)) });
  assert.ok(reads < 600000, `${reads} nodes read`);
});

test('a cut never splits a letter from its accent or an emoji', () => {
  for (const unit of ['e\u0301', '👩‍👩‍👧', '🇳🇴']) {
    for (let pad = 0; pad < unit.length; pad++) {
      const { text } = readerBlock({ type: 'ingress', text: 'x'.repeat(pad) + unit.repeat(60000) });
      const said = text.blocks[0].content[0].text.trimEnd().slice(pad);
      assert.equal(said.length % unit.length, 0, `${unit} after ${pad}: ends in ${JSON.stringify(said.slice(-6))}`);
    }
  }
});

test('a page of many large blocks is drawn in time, and the other blocks are there', () => {
  const large = Array.from({ length: 30 }, (_, i) => i % 2 ? { type: 'note', text: 'word '.repeat(6000) }
    : { type: 'bar-chart', bars: Array.from({ length: 800 }, (_, n) => ({ label: `Row ${n}`, value: n })) });
  const page = pageOf({ type: 'ingress', text: 'Between them' }), [section] = page.sections;
  const { places } = section.layout.frames.wide;
  large.forEach((block, i) => {
    section.blocks.push({ ...block, id: `large-${i}` });
    places[`large-${i}`] = { area: [10 + i, 1, 11 + i, 13] };
  });
  page.readingOrder = section.blocks.map(({ id }) => id);
  for (const [surface, draw] of SURFACE_LIST) {
    const started = performance.now();
    assert.match(draw(page), /Between them/, surface);
    const took = performance.now() - started;
    assert.ok(took < 8000, `${surface} took ${Math.round(took)} ms`);
  }
});
