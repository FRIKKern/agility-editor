// /live picks its frame by the page's own text, and a browser without container queries still gets a layout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../../src/model/m1-page.js';
import { FIT_WORDS } from '../../src/canvas/prose.js';
import { renderLive } from './dev-live-page.mjs';

test('/live: Wide from 48em of body, with the 768 px media rules where container queries are missing', () => {
  const html = renderLive({ section: createM1Page(), fields: [] }, null, []);
  const [queries, fallback = ''] = html.split('@supports not (container-type: inline-size) {');
  assert.match(queries, /body \{ container-type: inline-size; container-name: page; \}\n/);
  assert.match(queries, /@container page \(width < 48em\) \{\n[^@]*--agility-cols:8\b/);
  assert.match(queries, /@container page \(width >= 48em\) \{\n[^@]*--agility-cols:24\b/);
  // Named: the section's word-fit container (large text, prose.js) would otherwise answer for its blocks.
  assert.doesNotMatch(html, /@container \(/);
  assert.match(fallback, /^\n@media not all and \(min-width: 768px\) \{\n[^@]*--agility-cols:8\b/);
  assert.match(fallback, /\n@media \(min-width: 768px\) \{\n[^@]*--agility-cols:24\b[^@]*\}\n\}/);
});

test('/live with a fixed frame has no queries and no fallback', () => {
  for (const frame of ['compact', 'wide']) {
    const html = renderLive({ section: createM1Page(), fields: [] }, frame, []);
    // The word fit's container (large text only, for heading sizes, prose.js) picks no frame.
    assert.doesNotMatch(html.replaceAll(FIT_WORDS, ''), /@container|@supports|container-type/, frame);
  }
});
