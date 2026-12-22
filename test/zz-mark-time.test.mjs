import assert from 'node:assert/strict';
import test from 'node:test';
import { historyStore } from '../src/chrome/standalone-history-store.js';
import { sha256 } from '../src/history/checkpoint-store-hash.js';
import { createM1Page } from '../src/model/m1-page.js';

const WORDS = 'Our weekend guide to the coast has room for one more walk along the harbour. ';
const text = (blocks, size) => {
  const section = createM1Page();
  section.blocks = Array.from({ length: blocks }, (_, i) => ({ type: 'paragraph', id: `p${i}`,
    text: WORDS.repeat(Math.ceil(size / WORDS.length)).slice(0, size) }));
  return section;
};
const image = (bytes) => {
  const section = createM1Page();
  section.blocks[2].src = 'data:image/png;base64,' + 'QUJD'.repeat(bytes / 4);
  return section;
};
const time = (run) => {
  const all = [];
  for (let i = 0; i < 21; i++) { const from = performance.now(); run(); all.push(performance.now() - from); }
  const first = all[0], sorted = [...all].sort((a, b) => a - b);
  return `first ${first.toFixed(1)} ms, median ${sorted[10].toFixed(1)} ms, slowest ${sorted[20].toFixed(1)} ms`;
};
test('MARKTIME', (t) => {
  const data = new Map();
  const store = historyStore(/** @type {any} */ ({ sessionStorage: { getItem: (k) => data.get(k),
    setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) } }));
  const step = { label: 'Edit', actor: 'person', text: false, before: null, after: null,
    ops: [{ op: 'patch-block', id: 'p1', set: { text: 'One' } }] };
  const history = { undo: [step], redo: [], fields: [] };
  for (const [name, section] of Object.entries({ 'start page': createM1Page(), 'article, 40 paragraphs': text(40, 400),
    '1 MB of text, 1900 paragraphs': text(1900, 500), '1 MB, one image': image(1040000) })) {
    const json = JSON.stringify({ section, fields: [], values: {} });
    const page = { section, fields: [], values: {} };
    const draft = /** @type {any} */ ({ rev: '1', section });
    t.diagnostic(`MARKTIME ${name}, ${Buffer.byteLength(json)} bytes: all of it ${time(() =>
      store.sending(draft, page, history))}; the SHA-256 alone ${time(() => sha256(json))}`);
    assert.equal(data.size, 1);
  }
});
