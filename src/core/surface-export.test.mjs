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

/** @param {ReturnType<typeof buildSurfaceExport>} bundle */
function blocked({ ok, email, tui }) {
  assert.deepEqual([ok, email.html, tui.frame], [false, null, null]);
}

test('builds one compatible bundle in authored order with live field values', () => {
  const page = section();
  const { web, email, tui, parity, ok } = buildSurfaceExport(page, settings());
  assert.equal(ok, true);
  const ids = ['start', 'intro', 'map', 'route'];
  assert.deepEqual(web.snapshot.frames.wide.blocks.map(({ id }) => id), ids);
  assert.deepEqual(web.snapshot.frames.wide.blocks[0].boundFieldRefs, ['trail.title']);
  assert.deepEqual([...email.html.matchAll(/data-block-id="([^"]+)"/g)].map((match) => match[1]), ids);
  assert.match(email.html, /data-field-ref="trail\.title"/);
  assert.match(email.html, /<h1>Walk &amp; explore<\/h1>/);
  assert.match(email.html, /Cross at the bridge &lt;then turn&gt;\./);
  assert.match(email.html, /<p>Open route<\/p>/);
  assert.deepEqual(email.compatibility, analyzeMailCompatibility(email.html));
  const rows = tui.frame.split('\n').map((line) => line.slice(2, -2).trim());
  assert.ok(!tui.frame.includes('data-block-id') && !rows.some((row) => ids.includes(row)), 'no pane draws an id');
  assert.match(tui.frame, /\[field: Trail name\]/);
  assert.ok(!tui.frame.includes('trail.title'));
  assert.match(tui.frame, /Walk & explore/);
  assert.match(tui.frame, /Cross at the bridge <then turn>\./);
  assert.match(tui.frame, /\[figure: Route beside the creek\]/);
  assert.equal(tui.art[0].result.kind, 'card');
  assert.deepEqual(parity.tui, { ...parity.email, surface: 'tui' });
  assert.equal(parity.email.metrics.matchedBlocks, 4);

  page.blocks.push({ id: 'rule', type: 'divider' }, { id: 'clip', type: 'video' });
  const mixed = buildSurfaceExport(page, settings()).email;
  assert.equal(mixed.html, email.html);
  assert.deepEqual(mixed.ir.ledger.losses.map(({ blockId }) => blockId), ['rule', 'clip']);
});

test('is deterministic for JSON-equivalent input and does not alias input or other runs', () => {
  const input = section();
  const options = settings();
  const before = structuredClone({ input, options });
  const first = buildSurfaceExport(input, options);
  const reversed = JSON.parse(JSON.stringify(input), (_, value) => value && typeof value === 'object' &&
    !Array.isArray(value) ? Object.fromEntries(Object.entries(value).reverse()) : value);
  const second = buildSurfaceExport(reversed, options);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  first.web.snapshot.frames.wide.blocks[0].area[0] = 10;
  first.email.ir.chunks[0].nodes[0].content.heading = 'Changed';
  first.tui.ir.nodes[0].block.heading = 'Changed';
  first.tui.art[0].result.fallback.alt = 'Changed';
  assert.deepEqual({ input, options }, before);
  assert.deepEqual(second, buildSurfaceExport(input, options));
});

test('retains an unresolved field with its fallback and supports heading label as legacy copy', () => {
  const input = section();
  input.blocks[0].binding = { field: 'trail.title', fallback: 'Pending trail name' };
  input.blocks.push({ id: 'end', type: 'heading', label: 'Next steps' });
  const options = settings();
  options.doc = {};
  const bundle = buildSurfaceExport(input, options);
  assert.equal(bundle.ok, true);
  assert.match(bundle.email.html, /<h1>Pending trail name<\/h1>.*<h2>Next steps<\/h2>/);
  assert.match(bundle.tui.frame, /Pending trail name/);
  assert.match(bundle.tui.frame, /Next steps/);
});

test('uses a stored image alt on both surfaces when the authored figure has none', () => {
  const input = section();
  input.blocks[2] = { id: 'map', type: 'figure', binding: { field: 'trail.asset', mode: 'media' } };
  const options = settings();
  options.schema.fields.push({ name: 'trail.asset', type: 'image', title: 'Map' });
  options.doc = { trail: { title: 'Trail guide', asset: { src: '/updated.png', alt: 'New route map' } } };
  const bundle = buildSurfaceExport(input, options);
  assert.equal(bundle.ok, true);
  assert.match(bundle.email.html, /src="\/updated\.png" alt="New route map"/);
  assert.match(bundle.tui.frame, /\[figure: New route map\]/);
  assert.equal(bundle.parity.tui.metrics.preservedFields, 2);
});

test('applies Web metrics and TUI frame, width, focus, and raster settings independently', () => {
  const input = section();
  input.layout.frames.compact.places = { map: { area: [3, 1, 7, 3], focal: [0.5, 0.5] } };
  const options = settings();
  options.webMetrics = { sheet: { width: 640 } };
  /** @type {Pixel[][]} */ const pixels = Array.from({ length: 4 }, () => Array.from({ length: 8 }, (_, col) => {
    const channel = col < 4 ? low : high;
    return [channel, channel, channel];
  }));
  options.tui = {
    cols: 48, frame: 'compact', readOnly: true, focusId: 'map', artMode: 'mono', media: { map: { pixels } },
  };
  const { ok, web, tui } = buildSurfaceExport(input, options);
  assert.equal(ok, true);
  assert.equal(web.snapshot.frames.sheet.width, 640);
  assert.equal(tui.ir.frame, 'compact');
  assert.equal(tui.ir.readOnly, true);
  assert.match(tui.frame, /┏[^┛]*\[figure: Route beside the creek\][^┛]*┛/u, 'focus is on the figure pane');
  assert.equal(tui.frame.match(/┏/gu)?.length, 1, 'one pane has the focus border');
  assert.deepEqual(tui.art[0].result, { kind: 'art', mode: 'mono', cols: 8, rows: 2,
    lines: ['    ####', '    ####'], fallback: tui.ir.nodes[2].fallback });
  options.tui.media.map = { pixels, focalBand: [0, 0, 0.5, 1] };
  const clipped = buildSurfaceExport(input, options);
  assert.equal(clipped.ok, true);
  assert.deepEqual(clipped.tui.art[0].result,
    { kind: 'card', reason: 'contrast', fallback: tui.ir.nodes[2].fallback });
});

test('reports a missing theme and refuses malformed theme channel data', () => {
  const options = settings();
  delete options.emailTheme;
  const missing = buildSurfaceExport(section(), options);
  assert.equal(missing.ok, false);
  assert.equal(missing.email.html, null);
  assert.deepEqual(missing.email.compatibility.findings.map(({ code }) => code), ['apple-mail-dark-tokens']);
  options.emailTheme = { ink: [256, 3, 1], paper: [10, 10, 10] };
  const invalid = buildSurfaceExport(section(), options);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.email.html, null);
  assert.deepEqual(invalid.email.findings.map(({ code, path }) => [code, path]), [['email-theme', 'emailTheme.ink']]);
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

test('rejects a heading jump on both surfaces even when each renderer can draw it', () => {
  const input = section();
  input.blocks.push({ id: 'details', type: 'heading', level: 3, heading: 'Route details' });
  const bundle = buildSurfaceExport(input, settings());
  blocked(bundle);
  assert.deepEqual(codes(bundle.parity.email), ['heading-skip']);
  assert.deepEqual(codes(bundle.parity.tui), ['heading-skip']);
});

test('missing media descriptions prevent either surface from claiming parity', () => {
  const input = section();
  input.blocks[2] = { id: 'map', type: 'image', src: '/trail.png' };
  const bundle = buildSurfaceExport(input, settings());
  blocked(bundle);
  assert.deepEqual(bundle.tui.art, []);
  assert.deepEqual(codes(bundle.parity.email), ['media-fallback']);
  assert.deepEqual(codes(bundle.parity.tui), ['media-fallback']);
});

test('fails closed for wrong stored field types and insufficient field marker coverage', () => {
  const input = section();
  const options = settings();
  const invalid = buildSurfaceExport(input, { ...options, doc: { trail: { title: 7 } } });
  blocked(invalid);
  assert.deepEqual(invalid.email.findings.map(({ code }) => code), ['binding-value']);
  assert.deepEqual(invalid.tui.findings.map(({ code }) => code), ['binding-value']);
  input.blocks[0].boundFieldRefs = ['trail.other'];
  const lost = buildSurfaceExport(input, options);
  blocked(lost);
  assert.deepEqual(lost.email.findings.map(({ code }) => code), ['mail-field-coverage']);
  assert.deepEqual(lost.tui.findings.map(({ code }) => code), ['tui-field-coverage']);
});

test('rejects raster data for a non-media block', () => {
  const { ok, email, tui } = buildSurfaceExport(section(), { ...settings(), tui: { media: { intro: {} } } });
  assert.equal(ok, false);
  assert.ok(email.html);
  assert.equal(tui.frame, null);
  assert.equal(tui.findings[0].path, 'tui.media.intro');
});

test('invalid source yields a stable failed bundle without invoking authored accessors', () => {
  let reads = 0;
  const accessor = Object.defineProperty(section(), 'id', {
    enumerable: true,
    get: () => { reads++; return 'trail'; },
  });
  const empty = { ...section(), blocks: [] };
  const broken = section();
  broken.layout.frames.wide.places.map.area[3] = 7;
  for (const [input, code, path] of [[empty, 'empty-web', 'section.blocks'], [broken, 'web-snapshot', 'section'],
    [accessor, 'export-data', 'section']]) {
    const result = buildSurfaceExport(input, settings());
    blocked(result);
    assert.deepEqual(result.web.findings.map((entry) => [entry.code, entry.path]), [[code, path]]);
    assert.equal(result.web.snapshot, null);
    assert.deepEqual(result.parity, { email: null, tui: null });
  }
  assert.equal(reads, 0);
});
