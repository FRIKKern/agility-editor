import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeMailCompatibility, GMAIL_CLIP_LIMIT_BYTES } from '../ops/mail-compat.js';
import { buildSurfaceExport } from './surface-export.js';

/** @import { Section } from '../model/types.js' */
/** @typedef {NonNullable<Parameters<typeof buildSurfaceExport>[1]>} Options */
/** @import { Pixel } from '../ops/tui-art.js' */

const low = 16;
const high = 240;
/** @type {Options['emailTheme']} */
const emailTheme = { ink: [high, high, high], paper: [low, low, low] };

/** @returns {Section} */
function section() {
  return {
    id: 'trail', type: 'section',
    blocks: [
      { id: 'start', type: 'heading', level: 1, heading: 'Trail guide', binding: { field: 'trail.title' } },
      { id: 'intro', type: 'paragraph', text: 'Cross at the bridge <then turn>.' },
      { id: 'map', type: 'figure', child: { src: '/trail.png', alt: 'Route beside the creek' }, caption: 'Creek map' },
      { id: 'route', type: 'action', href: '/route?x=1&y=2', label: 'Open route' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.s' }, relations: [{ rel: 'lead', block: 'start' }],
      frames: {
        wide: { cols: 4, ref: true, places: {
          start: { area: [1, 1, 2, 5] }, intro: { area: [2, 1, 3, 5] },
          map: { area: [3, 1, 7, 5], focal: [0.25, 0.75] }, route: { area: [7, 1, 8, 5] },
        } },
        compact: { cols: 2 },
      },
    },
  };
}

/** @returns {Options} */
function settings() {
  return {
    doc: { trail: { title: 'Walk & explore' } },
    schema: { type: 'page', fields: [{ name: 'trail.title', type: 'string', title: 'Trail name' }] },
    emailTheme: structuredClone(emailTheme),
  };
}

/** @param {NonNullable<ReturnType<typeof buildSurfaceExport>['parity']['email']>} report */
const codes = ({ issues }) => issues.map(({ code }) => code);

test('builds one compatible bundle in authored order with live field values', () => {
  const page = section();
  const { web, email, tui, parity, ok } = buildSurfaceExport(page, settings());
  assert.equal(ok, true);
  const ids = ['start', 'intro', 'map', 'route'];
  assert.deepEqual(web.snapshot.frames.wide.blocks.map(({ id }) => id), ids);
  assert.deepEqual(web.snapshot.frames.wide.blocks[0].boundFieldRefs, ['trail.title']);
  assert.deepEqual([...email.html.matchAll(/data-block-id="([^"]+)"/g)].map((match) => match[1]), ids);
  assert.match(email.html, /data-field-ref="trail\.title"/);
  assert.match(email.html, /<h1 style="[^"]+" dir="auto">Walk &amp; explore<\/h1>/);
  assert.match(email.html, /Cross at the bridge &lt;then turn&gt;\./);
  assert.match(email.html, /<p dir="auto">Open route<\/p>/);
  assert.deepEqual(email.compatibility, analyzeMailCompatibility(email.html));
  const rows = tui.frame.split('\n').map((line) => line.slice(2, -2).trim());
  assert.ok(!tui.frame.includes('data-block-id') && !rows.some((row) => ids.includes(row)), 'no pane draws an id');
  assert.match(tui.frame, /\[field: Trail name\]/);
  assert.ok(!tui.frame.includes('trail.title'));
  assert.match(tui.frame, /Walk & explore/);
  assert.match(tui.frame, /Cross at the bridge <then turn>\./);
  assert.match(tui.frame, /\[image: Route beside the creek\]/);
  assert.equal(tui.art[0].result.kind, 'card');
  assert.deepEqual(parity.tui, { ...parity.email, surface: 'tui' });
  assert.equal(parity.email.metrics.matchedBlocks, 4);

  page.blocks.push({ id: 'rule', type: 'divider' }, { id: 'clip', type: 'video' });
  const mixed = buildSurfaceExport(page, settings()).email;
  assert.equal(mixed.html, email.html);
  assert.deepEqual(mixed.ir.ledger.losses.map(({ blockId }) => blockId), ['rule', 'clip']);
});

test('blocks a multi-byte email above the clipping budget and retains the compatibility evidence', () => {
  const input = section();
  const href = 'https://x.test/' + 'ø'.repeat(4000);
  for (let index = 0; index < 13; index++) {
    input.blocks.push({ id: `leg-${index}`, type: 'action', label: 'Open leg', href });
  }
  const { email, tui, ok } = buildSurfaceExport(input, settings());
  assert.equal(ok, false);
  assert.equal(email.html, null);
  assert.ok(email.compatibility.gmail.bytes > GMAIL_CLIP_LIMIT_BYTES);
  assert.deepEqual(email.compatibility.findings.map(({ code }) => code), ['gmail-clip']);
  assert.ok(tui.frame);
});

test('fails closed when mail moves blocks and keeps the independent TUI output', () => {
  const input = section();
  input.blocks[0].intent = { readingGroup: 'route', priority: 1 };
  input.blocks[1].intent = { readingGroup: 'route', priority: 2 };
  const bundle = buildSurfaceExport(input, settings());
  assert.equal(bundle.ok, false);
  assert.equal(bundle.email.html, null);
  assert.deepEqual(codes(bundle.parity.email), ['reading-order']);
  assert.equal(bundle.parity.tui.ok, true);
  assert.ok(bundle.tui.frame);
});
