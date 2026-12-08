import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectAlignedSurfaceFrames, solveSpineAlignment, verifyReadingOrderAlignment } from './spine-align.js';

const doc = () => ({ blocks: [
  { id: 'intro', type: 'heading', binding: { field: 'title' } },
  { id: 'body', type: 'text', binding: { field: 'article.summary' } },
  { id: 'note', type: 'text' },
] });
const box = (id, x, y, width, height) => ({ id, x, y, width, height });
const intro = () => ({ blocks: [doc().blocks[0]] });
const place = ({ x, y, width, height }) => [x, y, width, height];
const withWeb = (boxes) => ({ surfaces: { web: { width: 960, boxes } } });
const checkFindings = (report, surface, phase) => report.findings
  .filter((finding) => finding.surface === surface && finding.phase === phase)
  .map(({ code, blockIds }) => [code, ...blockIds]);

test('projects authored order and fields onto Tier-1 grids', () => {
  const state = doc();
  const result = solveSpineAlignment(state);
  assert.equal(result.ok, true);
  assert.deepEqual(result.readingOrder, ['intro', 'body', 'note']);
  assert.deepEqual(Object.keys(result.frames), ['web', 'email', 'tui']);
  const { web, email, tui } = result.frames;
  assert.deepEqual([web.cols, email.cols, tui.cols], [24, 1, 80]);
  for (const frame of Object.values(result.frames)) {
    assert.deepEqual(frame.readingOrder, result.readingOrder);
    assert.deepEqual(frame.boxes.map(({ id }) => id), result.readingOrder);
    assert.deepEqual(frame.boxes.map(({ fields }) => fields), [['title'], ['article.summary'], []]);
  }
  assert.deepEqual(email.boxes.map(place), [[0, 0, 600, 48], [0, 48, 600, 48], [0, 96, 600, 48]]);
  assert.deepEqual(tui.boxes.map(place), [[0, 0, 80, 1], [0, 1, 80, 1], [0, 2, 80, 1]]);
  assert.deepEqual(projectAlignedSurfaceFrames({ section: state }), result.frames);
});

test('snaps a Web split and projects it to TUI and Email', () => {
  const opts = withWeb([
    box('note', 2, 60.6, 953, 35.2),
    box('body', 480, 0.9, 478, 46.4),
    box('intro', 1, 0.2, 478, 47.1),
  ]);
  const { frames, findings } = solveSpineAlignment(doc(), opts);
  assert.deepEqual(findings, []);
  assert.equal(frames.web.cols, 12);
  assert.deepEqual(frames.web.boxes.map(place), [[0, 0, 480, 47], [480, 1, 480, 46], [0, 61, 960, 35]]);
  assert.deepEqual(frames.email.boxes.map(place), [[0, 0, 600, 47], [0, 47, 600, 46], [0, 93, 600, 35]]);
  assert.deepEqual(frames.tui.boxes.map(place), [[0, 0, 40, 1], [40, 0, 40, 1], [0, 1, 80, 1]]);
  assert.deepEqual(projectAlignedSurfaceFrames(doc(), withWeb(opts.surfaces.web.boxes.toReversed())), frames);
  assert.equal(projectAlignedSurfaceFrames(doc(), { surfaces: { web: { width: 360 } } }).web.cols, 8);
});

test('normalizes mail and caps Email sheets at 600 px', () => {
  for (const [width, sheet] of [[960, 600], [600, 600], [360, 360]]) {
    const settings = { width, boxes: [box('intro', 25, 1.6, 100, 6.7)] };
    const alias = projectAlignedSurfaceFrames(intro(), { surfaces: { mail: settings } });
    assert.deepEqual(alias, projectAlignedSurfaceFrames(intro(), { surfaces: { email: settings } }));
    assert.equal(alias.email.surface, 'email');
    assert.equal(alias.email.width, sheet);
    assert.equal(alias.email.viewportWidth, width);
    assert.deepEqual(place(alias.email.boxes[0]), [0, 2, sheet, 6]);
  }
  const settings = { width: 900, boxes: [box('intro', 580, 0, 40, 10)] };
  const report = verifyReadingOrderAlignment(intro(), { surfaces: { mail: settings } });
  assert.deepEqual(checkFindings(report, 'email', 'input'), [['out-of-bounds', 'intro']]);
  assert.throws(() => solveSpineAlignment(doc(), { surfaces: { mail: {}, email: {} } }), /both email and mail/);
});

test('snaps all TUI edges to exact cells at 80 and 120 columns', () => {
  const state = { blocks: doc().blocks.slice(0, 2) };
  for (const width of [80, 120]) {
    const boxes = [box('intro', 30.6, 0.6, 3.9, 2.8), box('body', width - 0.25, 3.6, 0.2, 0.15)];
    const { tui } = projectAlignedSurfaceFrames(state, { surfaces: { tui: { width, boxes } } });
    assert.equal(tui.width, width);
    assert.equal(tui.cols, width);
    assert.deepEqual(tui.boxes.map(place), [[31, 1, 4, 2], [width - 1, 4, 1, 1]]);
  }
  for (const width of [79, 81, 100, 119, 120.5, 121, 160]) {
    assert.throws(() => solveSpineAlignment(doc(), { surfaces: { tui: { width } } }), /surface width/);
  }
  assert.throws(() => solveSpineAlignment(doc(), { surfaces: { tui: { height: 1.5 } } }), /whole cells/);
});

test('reports overlaps and inversions and restores authored order', () => {
  const opts = withWeb([box('intro', 480, 0, 320, 40), box('body', 240, 0, 320, 40), box('note', 0, 40, 960, 40)]);
  const result = solveSpineAlignment(doc(), opts);
  assert.equal(result.ok, false);
  assert.deepEqual(checkFindings(result, 'web', 'input'), [
    ['sibling-overlap', 'intro', 'body'], ['reading-order-inversion', 'intro', 'body'],
  ]);
  assert.deepEqual(result.frames.web.boxes.map(place), [[480, 0, 320, 40], [240, 40, 320, 40], [0, 80, 960, 40]]);
  const verified = verifyReadingOrderAlignment(doc(), opts);
  assert.deepEqual(verified, { ok: false, readingOrder: result.readingOrder, findings: result.findings });
  assert.equal(verifyReadingOrderAlignment(doc(), { surfaces: result.frames }).ok, true);
});

test('detects inversions across overlapping row bands', () => {
  const opts = withWeb([box('intro', 640, 0, 240, 20), box('body', 320, 15, 240, 20), box('note', 0, 30, 240, 20)]);
  assert.deepEqual(checkFindings(solveSpineAlignment(doc(), opts), 'web', 'input'), [
    ['reading-order-inversion', 'body', 'note'], ['reading-order-inversion', 'intro', 'note'],
  ]);
});

test('reports measured and projected bounds violations', () => {
  const boxes = [box('intro', -1, 0, 4, 0.3), box('body', 0, 0.4, 4, 0.3), box('note', 76, 1, 5, 0.3)];
  const report = solveSpineAlignment(doc(), { surfaces: { tui: { width: 80, height: 2, boxes } } });
  assert.equal(report.ok, false);
  assert.deepEqual(checkFindings(report, 'tui', 'input'), [['out-of-bounds', 'intro'], ['out-of-bounds', 'note']]);
  assert.deepEqual(checkFindings(report, 'tui', 'snap'), [['sibling-overlap', 'intro', 'body']]);
  assert.deepEqual(checkFindings(report, 'tui', 'projection'), [['out-of-bounds', 'note']]);
  assert.deepEqual(report.frames.tui.boxes.map(place), [[0, 0, 3, 1], [0, 1, 4, 1], [76, 2, 4, 1]]);
  const height = { surfaces: { email: { height: 2.75, boxes: [box('intro', 0, 0, 600, 2.7)] } } };
  assert.deepEqual(checkFindings(solveSpineAlignment(intro(), height), 'email', 'snap'), [['out-of-bounds', 'intro']]);
});

test('retains shared fields and deduplicates slot and intent references', () => {
  const state = doc();
  Object.assign(state.blocks[0], { slots: { title: { binding: { field: 'shared' } } },
    intent: { boundFieldRefs: ['shared', 'summary'] }, boundFieldRefs: ['title'] });
  state.blocks[1].binding.field = 'shared';
  for (const frame of Object.values(projectAlignedSurfaceFrames(state))) {
    assert.deepEqual(frame.boxes.map(({ fields }) => fields), [['shared', 'summary', 'title'], ['shared'], []]);
  }
});

test('accepts null-prototype records and rejects custom prototypes', () => {
  const bare = (value) => Object.assign(Object.create(null), value);
  const state = bare({ blocks: [bare({ id: 'intro', binding: bare({ field: 'title' }) })] });
  const options = bare({ surfaces: bare({ web: bare({ boxes: [bare(box('intro', 0, 0, 1440, 48))] }) }) });
  assert.deepEqual(solveSpineAlignment(state, options), solveSpineAlignment(intro()));

  const exotic = (props) => Object.create(props);
  const invalid = [
    () => solveSpineAlignment(exotic(doc())),
    () => solveSpineAlignment({ blocks: [exotic(doc().blocks[0])] }),
    () => solveSpineAlignment(doc(), { surfaces: { web: exotic({ width: 960 }) } }),
    () => solveSpineAlignment(intro(), withWeb([exotic(box('intro', 0, 0, 1, 1))])),
    () => solveSpineAlignment(Object.setPrototypeOf([], null)),
  ];
  for (const invoke of invalid) assert.throws(invoke, /plain data record/);
});

test('rejects accessors and ignores unrelated properties', () => {
  let called = 0;
  const trap = (obj, key) => Object.defineProperty(obj, key, { get() { called++; throw new Error('called getter'); } });
  const api = solveSpineAlignment;
  const actions = [
    () => api(trap({}, 'blocks')),
    () => api({ blocks: [trap({}, 'id')] }),
    () => api({ blocks: [{ id: 'intro', binding: trap({}, 'field') }] }),
    () => api({ blocks: trap([{}], '0') }),
    () => api(doc(), { surfaces: { web: trap({}, 'boxes') } }),
    () => api(intro(), withWeb(trap([{}], '0'))),
    () => api(intro(), withWeb([trap(box('intro', 0, 0, 1, 1), 'height')])),
  ];
  for (const invoke of actions) assert.throws(invoke, /data property/);
  assert.throws(() => api(doc(), { surfaces: trap({ email: {} }, 'mail') }), /both email and mail/);
  assert.throws(() => api(Object.create(trap({}, 'blocks'))), /plain data record/);
  assert.equal(api(trap(doc(), 'fields'), trap({}, 'metadata')).ok, true);
  assert.equal(called, 0);
});

test('rejects huge sparse arrays, disguised holes and subclasses', () => {
  class Subclass extends Array {}
  const huge = Array(1_000_000);
  const withTail = Array(1_000_000);
  withTail[0] = withTail[withTail.length - 1] = 1;
  const padded = Object.assign([, doc().blocks[0]], { extra: 1 });
  for (const input of [huge, withTail, padded, new Subclass(doc().blocks[0]), Object.setPrototypeOf([], null)]) {
    assert.throws(() => solveSpineAlignment({ blocks: input }), /dense standard array/);
    assert.throws(() => solveSpineAlignment(doc(), withWeb(input)), /dense standard array/);
    const state = { blocks: [{ id: 'intro', intent: { boundFieldRefs: input } }] };
    assert.throws(() => solveSpineAlignment(state), /dense standard array/);
  }
});

test('rejects invalid geometry, coverage, and identities', () => {
  for (const width of [NaN, Infinity, -Infinity, '600', null, true, 0, -1, Number.MIN_VALUE, 2 ** 53]) {
    assert.throws(() => solveSpineAlignment(doc(), { surfaces: { web: { width: /** @type {any} */ (width) } } }),
      RangeError);
  }
  for (const candidate of [box('intro', 0, 0, 1, 0), box('intro', 0, 0, -1, 1), box('intro', 0, '1', 1, 1),
    box('intro', Infinity, 0, 10, 10), box('intro', Number.MAX_SAFE_INTEGER, 0, 4, 1), box('intro', 0, 0, 1, NaN)]) {
    assert.throws(() => solveSpineAlignment(intro(), withWeb([candidate])), RangeError);
  }
  assert.throws(() => solveSpineAlignment(intro(), withWeb([])), /cover every authored sibling/);
  assert.throws(() => solveSpineAlignment(intro(), withWeb([box('other', 0, 0, 1, 1)])), /authored block IDs/);
  assert.throws(() => solveSpineAlignment(doc(), withWeb(Array(3).fill(box('intro', 0, 0, 1, 1)))), /unique/);
  assert.throws(() => solveSpineAlignment({ blocks: [] }), /at least one authored block/);
  assert.throws(() => solveSpineAlignment({ blocks: [{ id: 'intro', binding: { field: 'a.__proto__' } }] }), /safe/);
});

test('deeply freezes detached results', () => {
  const state = intro(), options = withWeb([box('intro', -1, 0, 100, 48)]);
  const snapshot = structuredClone({ state, options });
  function assertFrozen(value) {
    if (value === null || typeof value !== 'object') return;
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) assertFrozen(child);
  }
  const result = solveSpineAlignment(state, options);
  assertFrozen(result);
  assertFrozen(verifyReadingOrderAlignment(state, options));
  assertFrozen(projectAlignedSurfaceFrames(state, options));
  assert.throws(() => Array.prototype.push.call(result.frames.web.boxes[0].fields, 'other'), TypeError);
  assert.deepEqual({ state, options }, snapshot);
  state.blocks[0].binding.field = 'other';
  options.surfaces.web.boxes[0].x = 80;
  assert.deepEqual(result.frames.web.boxes[0].fields, ['title']);
  assert.equal(result.frames.web.boxes[0].x, 0);
});
