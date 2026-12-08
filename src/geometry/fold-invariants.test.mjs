import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSpineFoldInvariants, rankAboveFoldBlocks, summarizeFoldViolations } from './fold-invariants.js';

const heading = () => ({ id: 'lead', type: 'heading', level: 1, binding: { field: 'story.title' } });
const action = () => ({ id: 'next', type: 'button', label: 'Continue' });
const box = (id, x, y, width, height) => ({ id, x, y, width, height });
const boxes = () => [box('lead', 1, 1, 12, 2), box('next', 1, 3, 12, 1)];

function fixture() {
  const doc = { story: { title: 'Weekly update' }, destination: '/continue' };
  const state = { doc, surfaces: {
    web: { blocks: /** @type {import('../model/types.js').Block[]} */ ([heading(), action()]) },
    email: { blocks: [{ id: 'lead', type: 'heading', heading: 'Weekly update' }, action()] },
    tui: { blocks: [heading(), { id: 'next', type: 'action', binding: { field: 'destination' } }] },
  } };
  const options = { layouts: { web: { 1280: boxes(), 375: boxes() }, email: { 600: boxes() },
    tui: { 80: boxes(), 120: boxes() } } };
  return { state, options };
}

const brief = (result) => result.violations.map(({ surface, width, code, role, blockId, siblingId }) =>
  [surface, width, code, role, blockId, siblingId]);

test('audits representative previews in surface and preset order', () => {
  const { state, options } = fixture();
  const result = checkSpineFoldInvariants(state, options);
  assert.equal(result.ok, true);
  assert.deepEqual(result.viewports.map(({ surface, width, height, firstScreen }) =>
    [surface, width, height, firstScreen.width, firstScreen.height]), [
    ['web', 1280, 720, 1280, 720], ['web', 375, 667, 375, 667], ['email', 600, 480, 600, 480],
    ['tui', 80, 24, 80, 23], ['tui', 120, 40, 120, 39],
  ]);
  for (const { ranking } of result.viewports) {
    assert.deepEqual(ranking.map(({ id, role }) => [id, role]), [['lead', 'headline'], ['next', 'cta']]);
  }
  assert.equal(summarizeFoldViolations(result), 'No fold violations.');
});

test('normalizes mail in both records and rejects conflicts even during Web ranking', () => {
  const { state, options } = fixture();
  const { email: surface, ...surfaces } = state.surfaces;
  const { email: layout, ...layouts } = options.layouts;
  const legacy = { ...state, surfaces: { ...surfaces, mail: surface } };
  const settings = { layouts: { ...layouts, mail: layout } };
  assert.deepEqual(checkSpineFoldInvariants(legacy, settings), checkSpineFoldInvariants(state, options));
  assert.deepEqual(rankAboveFoldBlocks(legacy, 'mail', settings), rankAboveFoldBlocks(state, 'email', options));
  assert.throws(() => rankAboveFoldBlocks({ ...state, surfaces: { ...state.surfaces, mail: surface } }, 'web', options),
    /Both mail and email/);
  assert.throws(() => checkSpineFoldInvariants(state, { layouts: { ...options.layouts, mail: layout } }),
    /Both mail and email/);
});

test('detects horizontally and vertically clipped primaries at each surface boundary', () => {
  const { state, options } = fixture();
  Object.assign(options.layouts.web[1280][0], { x: -1 });
  Object.assign(options.layouts.web[375][1], { y: 666, height: 2 });
  Object.assign(options.layouts.email[600][0], { x: 599, width: 2 });
  Object.assign(options.layouts.email[600][1], { y: 480 });
  Object.assign(options.layouts.tui[80][1], { x: 79 });
  Object.assign(options.layouts.tui[120][0], { y: 38 });
  const result = checkSpineFoldInvariants(state, options);
  assert.equal(result.ok, false);
  assert.deepEqual(brief(result), [
    ['web', 1280, 'clipped-primary', 'headline', 'lead', null],
    ['web', 375, 'clipped-primary', 'cta', 'next', null],
    ['email', 600, 'clipped-primary', 'headline', 'lead', null],
    ['email', 600, 'outside-fold', 'cta', 'next', null],
    ['tui', 80, 'clipped-primary', 'cta', 'next', null],
    ['tui', 120, 'clipped-primary', 'headline', 'lead', null],
  ]);
});

test('detects missing primaries, missing measurements and unavailable CTA targets', () => {
  const { state, options } = fixture();
  state.surfaces.web.blocks = [];
  delete options.layouts.web[1280];
  options.layouts.web[375] = [];
  Object.assign(options.layouts.email[600][0], { visible: false });
  Object.assign(options.layouts.tui[80][1], { interactive: false });
  options.layouts.tui[120].pop();
  assert.deepEqual(brief(checkSpineFoldInvariants(state, options)), [
    ['web', 1280, 'missing-layout', null, null, null],
    ...[1280, 375].flatMap((width) => ['headline', 'cta'].map((role) =>
      ['web', width, 'missing-primary', role, null, null])),
    ['email', 600, 'outside-fold', 'headline', 'lead', null],
    ['tui', 80, 'unreachable-primary', 'cta', 'next', null],
    ['tui', 120, 'outside-fold', 'cta', 'next', null],
  ]);
});

test('uses field values and binding fallbacks before authored headline copy', () => {
  const { state, options } = fixture();
  const title = { binding: { field: 'story.title', fallback: 'Fallback' }, value: 'Authored' };
  state.surfaces.web.blocks[0] = { id: 'lead', type: 'text', intent: { role: 'headline' }, slots: { title } };
  const withFields = { ...state, doc: { fields: state.doc } };
  const checkWeb = () => brief(checkSpineFoldInvariants(withFields, options)).filter(([s]) => s === 'web');
  assert.deepEqual(checkWeb(), []);
  delete state.doc.story.title;
  assert.deepEqual(checkWeb(), []);
  delete title.binding.fallback;
  assert.deepEqual(checkWeb(), []);
  Object.assign(state.doc.story, { title: ' \u200b' });
  assert.deepEqual(checkWeb(), [
    ['web', 1280, 'missing-copy', 'headline', 'lead', null], ['web', 375, 'missing-copy', 'headline', 'lead', null],
  ]);
});

test('reports measured content clipping, ancestor clipping and overlap only between visible siblings', () => {
  const { state, options } = fixture();
  const note = { id: 'note', type: 'text' };
  const [lead, next] = state.surfaces.web.blocks;
  state.surfaces.web.blocks = [{ id: 'group', type: 'section', blocks: [lead, next, note] },
    { id: 'elsewhere', type: 'text' }];
  const rows = options.layouts.web[1280];
  rows.push(box('group', 1, 1, 9, 9), box('note', 1, 2, 1, 2), box('elsewhere', 1, 1, 12, 4));
  Object.assign(options.layouts.web[375][1], { clipped: true });
  assert.deepEqual(brief(checkSpineFoldInvariants(state, options)), [
    ['web', 1280, 'clipped-primary', 'headline', 'lead', null],
    ['web', 1280, 'sibling-overlap', 'headline', 'lead', 'note'],
    ['web', 1280, 'clipped-primary', 'cta', 'next', null],
    ['web', 1280, 'sibling-overlap', 'cta', 'next', 'note'],
    ['web', 375, 'clipped-primary', 'cta', 'next', null],
  ]);
  Object.assign(rows[3], { visible: false });
  rows[2].width = 12;
  assert.deepEqual(brief(checkSpineFoldInvariants(state, options)), [
    ['web', 375, 'clipped-primary', 'cta', 'next', null],
  ]);
});

test('ranks explicit primaries first and breaks ties by priority, clipped position and authored order', () => {
  const { state, options } = fixture();
  const group = state.surfaces.web.blocks, rows = options.layouts.web[375];
  group.push({ id: 'other', type: 'heading', level: 2, heading: 'Main', primary: true },
    { id: 'first', type: 'text', intent: { priority: 5 } }, { id: 'second', type: 'text', intent: { priority: 5 } },
    { id: 'earlier', type: 'text', intent: { priority: 5 } }, { id: 'below', type: 'text', intent: { priority: 10 } });
  rows.push(box('other', 0, 20, 30, 3), box('second', 2, 8, 1, 1), box('first', 2, 8, 1, 1),
    box('earlier', 1, 8, 1, 1), box('below', 0, 667, 8, 1));
  const settings = { ...options, width: 375 };
  assert.deepEqual(rankAboveFoldBlocks(state, 'web', settings).map(({ id }) => id),
    ['other', 'next', 'earlier', 'first', 'second', 'lead']);
});

test('diagnostics are deterministic and escape line breaks and terminal control sequences', () => {
  const { state, options } = fixture();
  const id = 'lead\n\u001b[2J\u2028';
  state.surfaces.email.blocks[0].id = id;
  options.layouts.email[600][0] = box(id, 1, 479, 12, 2);
  const expected = 'email 600x480 clipped-primary headline "lead\\n\\u001b[2J\\u{2028}"';
  assert.equal(summarizeFoldViolations(checkSpineFoldInvariants(state, options)), expected);
});

function poisoned(input, key) {
  return Object.defineProperty(input, key, { get() { assert.fail('input getter was invoked'); } });
}

test('uses own data descriptors for state, block lists, options, layouts, fields and diagnostics', () => {
  const cases = [
    ({ state }) => poisoned(state, 'surfaces'),
    ({ state }) => poisoned(state.surfaces.web.blocks, 0),
    ({ state }) => poisoned(state.surfaces.web.blocks[0], 'type'),
    ({ state }) => poisoned(state.doc.story, 'title'),
    ({ options }) => poisoned(options, 'layouts'),
    ({ options }) => poisoned(options.layouts.web, '1280'),
    ({ options }) => poisoned(options.layouts.web[1280][0], 'x'),
  ];
  for (const change of cases) {
    const input = fixture();
    change(input);
    assert.throws(() => checkSpineFoldInvariants(input.state, input.options), /data property/);
  }
  assert.throws(() => summarizeFoldViolations({ violations: [poisoned({}, 'message')] }), /data property/);
});

test('rejects custom prototypes and accepts null-prototype records', () => {
  const { state, options } = fixture();
  const title = state.doc.story;
  state.doc.story = Object.create(title);
  assert.throws(() => checkSpineFoldInvariants(state, options), /plain record/);
  state.doc.story = Object.assign(Object.create(null), title);
  assert.equal(checkSpineFoldInvariants(state, options).ok, true);
});

test('rejects million-slot sparse arrays, holes masked by keys, and Array subclasses', () => {
  class CustomArray extends Array {}
  const sparse = Array(1_000_000), middle = Array(1_000_000);
  middle[0] = heading();
  middle[999_999] = action();
  const masked = Object.assign([heading(), , action()], { spare: action() });
  for (const invalid of [sparse, middle, masked, new CustomArray(heading(), action())]) {
    const { state, options } = fixture();
    state.surfaces.web.blocks = invalid;
    assert.throws(() => checkSpineFoldInvariants(state, options), /dense array|standard array/);
    assert.throws(() => summarizeFoldViolations({ violations: invalid }), /dense array|standard array/);
  }
});

test('rejects invalid numbers, types and surfaces', () => {
  for (const value of [NaN, Infinity, '9', null, {}, 1n, Symbol('x')]) {
    const { state, options } = fixture();
    Object.assign(options.layouts.web[1280][0], { x: value });
    assert.throws(() => checkSpineFoldInvariants(state, options), /invalid box bounds/);
  }
  const { state, options } = fixture();
  assert.throws(() => rankAboveFoldBlocks(state, 'web', { ...options, width: null }), /preview width/);
  assert.throws(() => rankAboveFoldBlocks(state, /** @type {any} */ ('pdf'), options), /Unsupported/);
  Object.assign(options.layouts.tui[80][0], { x: 0.5 });
  assert.throws(() => checkSpineFoldInvariants(state, options), /invalid box bounds/);
  Object.assign(options.layouts.web[1280][0], { visible: 'true' });
  assert.throws(() => checkSpineFoldInvariants(state, options), /boolean flag/);
});

test('returns deeply frozen snapshots and keeps all input records mutable', () => {
  const { state, options } = fixture();
  options.layouts.web[1280][1].height = 0;
  const before = structuredClone({ state, options });
  const result = checkSpineFoldInvariants(state, options);
  const rank = rankAboveFoldBlocks(state, 'web', options);
  const verify = (value) => {
    if (!value || typeof value !== 'object') return;
    assert.equal(Object.isFrozen(value), true);
    Object.values(value).forEach(verify);
  };
  verify(result);
  verify(rank);
  assert.deepEqual({ state, options }, before);
  assert.throws(() => Object.assign(result.viewports[0].firstScreen, { x: 10 }), TypeError);
  options.layouts.web[1280][0].x = 40;
  state.surfaces.web.blocks.pop();
  assert.equal(rank[0].id, 'lead');
});
