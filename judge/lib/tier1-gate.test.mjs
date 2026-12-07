import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyTier1Gate } from './tier1-gate.mjs';

const VIEWPORTS = { web: ['1280', '768', '360'], email: ['600', '375'], tui: ['80x24', '100x32', '160x48'] };
const STAGES = ['stage1', 'stage2'];
const PASS = { status: 'pass', failures: [] };
const matrix = STAGES.flatMap((stage) => Object.entries(VIEWPORTS).flatMap(([surface, viewports]) =>
  viewports.map((viewport) => ({ stage, surface, viewport, path: `${stage}.${surface}.${viewport}` }))));

function evidence() {
  const source = {
    doc_id: 'page', rev: 7, reading_order: ['title', 'hero', 'footer'],
    fields: [
      { blockId: 'title', field: 'story.title' },
      { blockId: 'footer', field: 'story.title' },
      { blockId: 'hero', field: 'story.hero_photo' },
    ],
    media: [{ blockId: 'hero', path: 'slots.cover' }, { blockId: 'hero', path: 'slots.detail' }],
  };
  const stage = (reviewed) => Object.fromEntries(Object.entries(VIEWPORTS).map(([surface, viewports]) => [
    surface, Object.fromEntries(viewports.map((viewport) => {
      const capture = structuredClone(source);
      const media = capture.media.map((ref) => ({ ...ref, ...(surface === 'tui'
        ? { fallback: `Figure for ${ref.path}` } : { alt: `Photo for ${ref.path}` }) }));
      const compatibility = surface === 'email' ? {
        gmail_bytes: 102_400, outlook_mso_wrap: true, apple_mail_dark_tokens: true, safe_stack: true,
      } : undefined;
      const [cols, rows] = viewport.split('x').map(Number);
      const frame = surface === 'tui' ? { line_cells: Array.from({ length: rows }, () => cols) } : undefined;
      const taste = reviewed ? { decision: 'use-stage-2', issues: [] } : undefined;
      return [viewport, { ...capture, media, compatibility, frame, taste }];
    })),
  ]));
  return { source, stage1: stage(false), stage2: stage(true) };
}

function blocked(bundle, ...failures) {
  assert.deepEqual(verifyTier1Gate(bundle), { status: 'fail', failures });
}

function issue(code, path, details = {}) {
  return { code, path, ...details };
}

test('complete JSON evidence passes without mutation', () => {
  const bundle = evidence();
  const before = JSON.stringify(bundle);
  const verdict = verifyTier1Gate(bundle);
  assert.deepEqual(verdict, PASS);
  assert.equal(JSON.stringify(bundle), before);
  assert.deepEqual(verifyTier1Gate(JSON.parse(before)), PASS);
});

test('empty binding and media inventories must be explicit', () => {
  const bundle = evidence();
  bundle.source.fields = [];
  bundle.source.media = [];
  for (const { stage, surface, viewport } of matrix) {
    Object.assign(bundle[stage][surface][viewport], { fields: [], media: [] });
  }
  assert.deepEqual(verifyTier1Gate(bundle), PASS);
  delete bundle.stage2.tui['100x32'].media;
  blocked(bundle, issue('missing-inventory', 'stage2.tui.100x32.media'));
});

test('every viewport is mandatory at both stages', () => {
  for (const { stage, surface, viewport, path } of matrix) {
    const bundle = evidence();
    delete bundle[stage][surface][viewport];
    blocked(bundle, issue('missing-capture', path));
  }
});

test('empty or malformed releases report all required captures', () => {
  const missing = matrix.map(({ path }) => issue('missing-capture', path));
  for (const bundle of [undefined, null, 1, [], {}, { source: [], stage1: false, stage2: 'pass' }]) {
    blocked(bundle, issue('invalid-revision', 'source'), issue('invalid-reading-order', 'source.reading_order'),
      issue('missing-inventory', 'source.fields'), issue('missing-inventory', 'source.media'), ...missing);
  }
});

test('unexpected matrix keys fail in stable order', () => {
  const bundle = evidence();
  bundle.stage1.print = {};
  bundle.stage1.pdf = {};
  bundle.stage2.email['0375'] = bundle.stage2.email[375];
  delete bundle.stage2.email[375];
  const failures = [issue('unexpected-evidence', 'stage1["pdf"]'), issue('unexpected-evidence', 'stage1["print"]'),
    issue('unexpected-evidence', 'stage2.email["0375"]'), issue('missing-capture', 'stage2.email.375')];
  blocked(bundle, ...failures);
  bundle.stage1 = Object.fromEntries(Object.entries(bundle.stage1).reverse());
  blocked(bundle, ...failures);
});

test('captures require own data properties', () => {
  const bundle = evidence();
  bundle.stage1.email = Object.create(bundle.stage1.email);
  Object.defineProperty(bundle.stage2.tui, '80x24', { get() { throw Error('unexpected getter'); } });
  blocked(bundle, issue('missing-capture', 'stage1.email.600'), issue('missing-capture', 'stage1.email.375'),
    issue('missing-capture', 'stage2.tui.80x24'));
});

test('capture identity must match the source revision', () => {
  const bundle = evidence();
  Object.assign(bundle.stage1.web[1280], { rev: '7' });
  delete bundle.stage2.web[768].rev;
  bundle.stage2.email[600].doc_id = 'different-page';
  blocked(bundle, issue('revision-mismatch', 'stage1.web.1280'), issue('revision-mismatch', 'stage2.web.768'),
    issue('revision-mismatch', 'stage2.email.600'));
  for (const rev of [undefined, ' ', -1, 1.5, Infinity]) {
    const bundle = evidence();
    Object.assign(bundle.source, { rev });
    blocked(bundle, issue('invalid-revision', 'source'));
  }
});

test('shared reading-order drift fails against source order', () => {
  const bundle = evidence();
  const failures = [];
  for (const { stage, surface, viewport, path } of matrix) {
    bundle[stage][surface][viewport].reading_order.reverse();
    failures.push(issue('reading-order-mismatch', `${path}.reading_order`));
  }
  blocked(bundle, ...failures);
  const extra = evidence();
  extra.stage1.web[360].reading_order.push('extra');
  blocked(extra, issue('reading-order-mismatch', 'stage1.web.360.reading_order'));
});

test('empty, duplicate, sparse and invisible reading-order IDs fail', () => {
  for (const order of [[], ['title', 'title'], Array(3), ['title', '\u200b', 'footer']]) {
    const bundle = evidence();
    bundle.source.reading_order = order;
    bundle.stage2.web[360].reading_order = order;
    blocked(bundle, issue('invalid-reading-order', 'source.reading_order'),
      issue('invalid-reading-order', 'stage2.web.360.reading_order'));
  }
});

test('binding coverage uses block and field pairs', () => {
  const bundle = evidence();
  const capture = bundle.stage1.tui['80x24'];
  capture.fields.reverse();
  assert.deepEqual(verifyTier1Gate(bundle), PASS);
  capture.fields[1] = { blockId: 'footer', field: 'story.subtitle' };
  blocked(bundle, issue('missing-binding', 'stage1.tui.80x24.fields', { blockId: 'footer', field: 'story.title' }),
    issue('unexpected-binding', 'stage1.tui.80x24.fields[1]', { blockId: 'footer', field: 'story.subtitle' }));
});

test('binding inventories reject malformed, unsafe and duplicate refs', () => {
  const bundle = evidence();
  delete bundle.source.fields;
  const capture = bundle.stage2.email[375];
  const unsafe = ['story..alt', 'story.__proto__.alt', 'story.constructor', 'story.prototype'];
  capture.fields.push({ blockId: 'extra', field: 'story.title' });
  capture.fields.push(...unsafe.map((field) => ({ blockId: 'hero', field })));
  delete capture.fields[0];
  capture.fields.push(capture.fields[2]);
  const path = 'stage2.email.375.fields';
  blocked(bundle, issue('missing-inventory', 'source.fields'), issue('invalid-binding', `${path}[0]`),
    ...[3, 4, 5, 6, 7].map((index) => issue('invalid-binding', `${path}[${index}]`)),
    issue('duplicate-binding', `${path}[8]`, { blockId: 'hero', field: 'story.hero_photo' }));
});

test('media coverage checks each source slot', () => {
  const bundle = evidence();
  const media = bundle.stage1.email[600].media;
  media.reverse();
  assert.deepEqual(verifyTier1Gate(bundle), PASS);
  media[0].path = 'slots.other';
  media.push(media[1]);
  const path = 'stage1.email.600.media';
  blocked(bundle, issue('duplicate-media', `${path}[2]`, { blockId: 'hero', mediaPath: 'slots.cover' }),
    issue('missing-media', path, { blockId: 'hero', mediaPath: 'slots.detail' }),
    issue('unexpected-media', `${path}[0]`, { blockId: 'hero', mediaPath: 'slots.other' }));
});

test('Web and Email accept alt or substitutes and TUI requires visible fallback', () => {
  const bundle = evidence();
  for (const capture of [bundle.stage1.web[768], bundle.stage2.email[375]]) {
    capture.media[0] = { ...bundle.source.media[0], fallback: '景色' };
  }
  assert.deepEqual(verifyTier1Gate(bundle), PASS);
  Object.assign(bundle.stage1.web[768].media[0], { fallback: '\u200b\u0000 ' });
  bundle.stage2.tui['160x48'].media[0] = { ...bundle.source.media[0], alt: 'Hidden in metadata' };
  blocked(bundle, ...['stage1.web.768', 'stage2.tui.160x48'].map((path) =>
    issue('missing-alt-fallback', `${path}.media[0]`, { blockId: 'hero', mediaPath: 'slots.cover' })));
});

test('Email requires each client rule and rejects Gmail clipping', () => {
  const bundle = evidence();
  bundle.stage1.email[600].compatibility.gmail_bytes++;
  bundle.stage1.email[375].compatibility.outlook_mso_wrap = false;
  delete bundle.stage2.email[600].compatibility.apple_mail_dark_tokens;
  Object.assign(bundle.stage2.email[375].compatibility, { safe_stack: 'true' });
  blocked(bundle,
    issue('gmail-clip', 'stage1.email.600.compatibility.gmail_bytes', { measured: 102_401, limit: 102_400 }),
    issue('outlook-mso-wrap', 'stage1.email.375.compatibility.outlook_mso_wrap'),
    issue('apple-mail-dark-tokens', 'stage2.email.600.compatibility.apple_mail_dark_tokens'),
    issue('mail-safe-stack', 'stage2.email.375.compatibility.safe_stack'));
});

test('Email requires a report and positive integer bytes', () => {
  const path = 'stage2.email.375.compatibility';
  for (const gmail_bytes of [undefined, '1024', 0, -1, 1.5, Infinity, NaN]) {
    const bundle = evidence();
    Object.assign(bundle.stage2.email[375].compatibility, { gmail_bytes });
    blocked(bundle, issue('invalid-gmail-size', `${path}.gmail_bytes`));
  }
  const bundle = evidence();
  delete bundle.stage2.email[375].compatibility;
  const verdict = verifyTier1Gate(bundle);
  assert.equal(verdict.status, 'fail');
  assert.deepEqual(verdict.failures.map(({ code }) => code),
    ['invalid-gmail-size', 'outlook-mso-wrap', 'apple-mail-dark-tokens', 'mail-safe-stack']);
});

test('all TUI sizes enforce inclusive width and height budgets', () => {
  for (const viewport of VIEWPORTS.tui) {
    const [cols, rows] = viewport.split('x').map(Number);
    const bundle = evidence();
    const checkpoint = bundle.stage1.tui[viewport].frame.line_cells;
    checkpoint[0] = 0;
    assert.deepEqual(verifyTier1Gate(bundle), PASS);
    checkpoint.push(cols);
    bundle.stage2.tui[viewport].frame.line_cells[0] = cols + 1;
    const path = `tui.${viewport}.frame.line_cells`;
    blocked(bundle,
      issue('frame-row-budget', `stage1.${path}`, { measured: rows + 1, limit: rows }),
      issue('frame-column-budget', `stage2.${path}[0]`, { measured: cols + 1, limit: cols }));
  }
});

test('TUI requires nonempty and valid cell measurements', () => {
  const path = 'stage1.tui.80x24.frame.line_cells';
  const cases = /** @type {const} */ ([
    [undefined, [issue('invalid-frame', path)]], [[], [issue('invalid-frame', path)]],
    [[0, 0], [issue('empty-frame', path)]], [[80, , 80], [issue('invalid-frame-line', `${path}[1]`)]],
    [[80, NaN, Infinity, -1, 2.5, '80'], [1, 2, 3, 4, 5].map((i) => issue('invalid-frame-line', `${path}[${i}]`))],
  ]);
  for (const [line_cells, failures] of cases) {
    const bundle = evidence();
    Object.assign(bundle.stage1.tui['80x24'], { frame: { line_cells } });
    blocked(bundle, ...failures);
  }
});

test('Stage 2 requires affirmative taste review and an empty issue list', () => {
  const bundle = evidence();
  delete bundle.stage2.web[1280].taste;
  bundle.stage2.email[600].taste.decision = 'refine-stage-2';
  bundle.stage2.email[375].taste.decision = 'rollback-to-stage-1';
  bundle.stage2.tui['80x24'].taste.issues.push({ check: 'legibility' });
  delete bundle.stage2.tui['100x32'].taste.issues;
  blocked(bundle, ...['web.1280', 'email.600', 'email.375', 'tui.80x24', 'tui.100x32'].map((key) =>
    issue('taste-review', `stage2.${key}.taste`)));
});
