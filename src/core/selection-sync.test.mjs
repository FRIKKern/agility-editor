import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelectionSync } from './selection-sync.js';
import { mapBlockSlots } from '../ops/slot-map.js';

const view = (...blocks) => ({ blocks: blocks.map((block) => typeof block === 'string' ? { id: block } : block) });
const bound = (field, text = field) => ({ binding: { field }, text });
const pane = (state, surface) => state.panes.find((entry) => entry.surface === surface);

/** @param {ReturnType<typeof createSelectionSync>} sync
 * @param {Partial<import('./selection-sync.js').SelectionEvent>} [event] */
const select = (sync, event = {}) => sync.update({ surface: 'web', revision: sync.read().revision + 1, ...event });

test('normalizes mail and orders groups per surface', () => {
  const sync = createSelectionSync({
    web: view('intro', 'body', 'end'), mail: view('end', 'intro', 'body'), tui: view('body', 'end'),
  });
  const state = sync.update({ surface: 'mail', revision: 1, selected: ['end', 'body', 'end'], blockId: 'body' });
  assert.equal(state.activeSurface, 'email');
  assert.deepEqual(pane(state, 'email').selected, ['end', 'body']);
  assert.deepEqual(pane(state, 'web').selected, ['body', 'end']);
  assert.deepEqual(pane(state, 'tui').selected, ['body', 'end']);
  assert.ok(state.panes.every(({ blockId, revision }) => blockId === 'body' && revision === 1));
});

test('clamps backward UTF-16 ranges to grapheme boundaries', () => {
  const sync = createSelectionSync({
    web: view({ id: 'copy', text: '0123456789' }),
    email: view({ id: 'copy', text: 'a👩‍💻e\u0301' }),
    tui: view({ id: 'copy', text: '' }),
  });
  const state = select(sync, { blockId: 'copy', range: { anchor: 99, focus: 4.9 } });
  assert.deepEqual(pane(state, 'email').range, { anchor: 8, focus: 1 });
  assert.deepEqual(pane(state, 'tui').range, { anchor: 0, focus: 0 });
  const next = select(sync, { surface: 'email', blockId: 'copy', range: { anchor: -3, focus: 7 } });
  assert.deepEqual(pane(next, 'email').range, { anchor: 0, focus: 6 });
  assert.deepEqual(pane(next, 'web').range, { anchor: 0, focus: 6 });
});

test('breaks block ties in source order', () => {
  const sync = createSelectionSync({
    web: view('before', { id: 'hidden', text: 'Hidden' }, 'after'),
    email: view('after', { id: 'before', text: 'Earlier' }), tui: view('other'),
  });
  const state = select(sync, { blockId: 'hidden', range: { anchor: 1, focus: 2 } });
  assert.equal(pane(state, 'email').blockId, 'before');
  assert.equal(pane(state, 'email').range, null);
  assert.equal(pane(state, 'tui').blockId, 'other');
});

test('moves pruned focus to the nearest surviving group member', () => {
  const sync = createSelectionSync({
    web: view('first', 'second', 'unselected', 'focused', 'last'),
    email: view('last', 'unselected', 'first', 'second'), tui: view(),
  });
  const state = select(sync, { selected: ['first', 'focused', 'second', 'last'], blockId: 'focused' });
  assert.deepEqual(pane(state, 'email').selected, ['last', 'first', 'second']);
  assert.equal(pane(state, 'email').blockId, 'last');
  assert.deepEqual(pane(state, 'tui'), {
    surface: 'tui', revision: 1, available: true, blockId: null, selected: [], field: null, range: null, cleared: true,
  });
});

test('clamps to text from the slot mapper', () => {
  const authored = { id: 'intro', type: 'heading', binding: { field: 'title', fallback: 'Draft' } };
  const web = mapBlockSlots(authored, 'web', { doc: { title: 'Long headline' } });
  const email = mapBlockSlots(authored, 'mail', { doc: { title: 'Brief' } });
  const sync = createSelectionSync({ web: view(web), email: view(email) });
  const state = select(sync, { selected: ['intro'], slot: 'title', range: { anchor: 2, focus: 11 } });
  assert.deepEqual(pane(state, 'email').range, { anchor: 2, focus: 5 });
});

test('tracks binding paths across slots, blocks, and directions', () => {
  const sync = createSelectionSync({
    web: view({ id: 'hero', slots: { subtitle: bound('doc.promo.summary', 'Read the latest') } }),
    email: view({ id: 'hero', slots: { subtitle: bound('other') } },
      { id: 'summary', slots: { meta: bound('promo.summary', 'Read it') } }),
    tui: view({ id: 'hero', slots: { badge: bound('promo.summary', 'Read') } }),
  });
  const state = select(sync, { blockId: 'hero', slot: 'subtitle', range: { anchor: 14, focus: 2 } });
  assert.deepEqual(pane(state, 'email').selected, ['summary']);
  assert.deepEqual(pane(state, 'email').field, { slot: 'meta', path: 'promo.summary' });
  assert.deepEqual(pane(state, 'email').range, { anchor: 7, focus: 2 });
  assert.deepEqual(pane(state, 'tui').field, { slot: 'badge', path: 'promo.summary' });
  const next = select(sync, { surface: 'email', blockId: 'summary', slot: 'meta', range: { anchor: 3, focus: 3 } });
  assert.equal(pane(next, 'web').blockId, 'hero');
  assert.deepEqual(pane(next, 'web').range, { anchor: 3, focus: 3 });
});

test('finds the nearest surviving binding in source order', () => {
  const sync = createSelectionSync({
    web: view({ id: 'hero', slots: {
      title: bound('title'), note: { text: 'Unbound' }, badge: bound('badge'), cta: bound('cta'),
    } }),
    email: view({ id: 'hero', slots: { title: bound('title'), cta: bound('cta') } }),
    tui: view({ id: 'hero', slots: { badge: { text: 'Unbound' } } },
      { id: 'more', slots: { meta: bound('meta') } }),
  });
  const state = select(sync, { blockId: 'hero', slot: 'badge', range: { anchor: 1, focus: 4 } });
  assert.deepEqual(pane(state, 'email').field, { slot: 'cta', path: 'cta' });
  assert.equal(pane(state, 'email').range, null);
  assert.deepEqual(pane(state, 'tui').field, { slot: 'meta', path: 'meta' });
  const next = sync.setProjections({ email: view('hero'), mail: view('legacy') });
  assert.equal(pane(next, 'email').field, null);
  assert.equal(pane(next, 'email').blockId, 'hero');
});

test('restores the origin after projection refresh', () => {
  const web = view({ id: 'copy', text: 'Long copy' });
  const sync = createSelectionSync({ web });
  select(sync, { blockId: 'copy', range: { anchor: 5, focus: 9 } });
  const pruned = sync.setProjections({ email: null, mail: web, tui: view() });
  assert.equal(pruned.activeSurface, 'tui');
  assert.equal(pane(pruned, 'email').available, false);
  const restored = sync.setProjections({ web, email: web });
  assert.equal(restored.activeSurface, 'web');
  assert.deepEqual(pane(restored, 'email').range, { anchor: 5, focus: 9 });
  const cleared = select(sync, { surface: 'email' });
  assert.ok(cleared.panes.every(({ cleared: empty }) => empty));
  assert.ok(sync.setProjections({ web }).panes.every(({ blockId }) => blockId === null));
});

test('ignores echoed and out-of-sequence events', () => {
  const sync = createSelectionSync({ web: view('a', 'b'), email: view('a', 'b'), tui: view('b') });
  const web = sync.update({ surface: 'web', revision: 1, blockId: 'a' });
  const email = pane(web, 'email');
  assert.equal(sync.update(email), web);
  assert.equal(sync.update({ ...email, blockId: 'b' }), web);
  assert.equal(sync.update({ surface: 'tui', revision: 3, blockId: 'b' }), web);
  const tui = sync.update({ surface: 'tui', revision: 2, blockId: 'b' });
  assert.equal(tui.activeSurface, 'tui');
  assert.equal(pane(tui, 'web').blockId, 'b');
  assert.equal(sync.update({ surface: 'web', revision: 2, blockId: 'a' }), tui);
  const refreshed = sync.setProjections({ web: view('a', 'b'), tui: view('b') });
  assert.equal(sync.update({ surface: 'web', revision: 3, blockId: 'a' }), refreshed);
  assert.equal(sync.update({ surface: 'email', revision: 4, blockId: 'a' }), refreshed);
  assert.equal(sync.update({ surface: 'web', revision: 4, blockId: 'a' }).activeSurface, 'web');
});

test('freezes detached snapshots', () => {
  const title = bound('title', 'Headline');
  const blocks = view({ id: 'intro', slots: { title } });
  const sync = createSelectionSync({ web: blocks });
  title.text = 'Changed';
  blocks.blocks.pop();
  const selected = ['intro'];
  const range = { anchor: 1, focus: 8 };
  const state = select(sync, { selected, slot: 'title', range });
  selected.pop();
  range.focus = 0;
  const web = pane(state, 'web');
  assert.deepEqual(web.selected, ['intro']);
  assert.deepEqual(web.range, { anchor: 1, focus: 8 });
  assert.ok([sync, state, state.panes, ...state.panes, web.selected, web.range, web.field].every(Object.isFrozen));
});

test('rejects projection accessors without invoking them', () => {
  let calls = 0;
  const trap = (object, key) => Object.defineProperty(object, key, { get() { calls++; } });
  const bad = [
    trap({}, 'web'), { web: trap({}, 'blocks') }, { web: { blocks: trap([{}], '0') } },
    { web: view(trap({}, 'id')) }, { web: view({ id: 'copy', slots: trap({}, 'title') }) },
    { web: view({ id: 'copy', slots: { title: { binding: trap({}, 'field') } } }) },
  ];
  const sync = createSelectionSync({ web: view('copy') });
  const before = sync.read();
  for (const input of bad) assert.throws(() => sync.setProjections(input), /data property/);
  assert.equal(sync.read(), before);
  assert.equal(calls, 0);
});

test('rejects event accessors without consuming the revision', () => {
  const sync = createSelectionSync({ web: view('copy') });
  const before = sync.read();
  let calls = 0;
  const trap = (object, key) => Object.defineProperty(object, key, { get() { calls++; } });
  const event = /** @type {const} */ ({ surface: 'web', revision: 1, blockId: 'copy' });
  for (const key of ['revision', 'surface', 'blockId', 'selected', 'slot', 'range']) {
    assert.throws(() => sync.update(trap({ ...event }, key)), /data property/);
  }
  assert.throws(() => sync.update({ ...event, selected: trap(['copy'], '0') }), /data property/);
  assert.throws(() => sync.update({ ...event, range: trap({ anchor: 0, focus: 1 }, 'focus') }), /data property/);
  assert.equal(sync.read(), before);
  assert.equal(calls, 0);
  assert.equal(sync.update(event).revision, 1);
});

test('rejects custom prototypes and sparse arrays', () => {
  const inherited = Object.create;
  class BlockList extends Array {}
  const sync = createSelectionSync({ web: view('copy') });
  const event = /** @type {const} */ ({ surface: 'web', revision: 1, blockId: 'copy' });
  for (const input of [inherited({ web: view('copy') }), { web: inherited(view('copy')) },
    { web: { blocks: Array(1) } }, { web: view(inherited({ id: 'copy' })) },
    { web: view({ id: 'copy', slots: { title: inherited(bound('title')) } }) }]) {
    assert.throws(() => sync.setProjections(input), TypeError);
  }
  assert.throws(() => sync.update(inherited(event)), /plain record/);
  assert.throws(() => sync.update({ ...event, range: inherited({ anchor: 0, focus: 1 }) }), /plain record/);
  assert.throws(() => sync.update({ ...event, selected: new BlockList() }), /array/);
  assert.equal(sync.read().revision, 0);
});

test('accepts null prototypes and ignores inherited getters', () => {
  const data = (properties) => Object.assign(Object.create(null), properties);
  const sync = createSelectionSync(data({ web: data(view(data({ id: 'copy' }))) }));
  let calls = 0;
  Object.defineProperty(Object.prototype, 'range', { configurable: true, get() { calls++; } });
  try {
    const state = sync.update({ surface: 'web', revision: 1, selected: ['copy'] });
    assert.equal(pane(state, 'web').range, null);
  } finally {
    delete Object.prototype['range'];
  }
  assert.equal(sync.update(data({ surface: 'web', revision: 2 })).revision, 2);
  assert.equal(calls, 0);
});

test('rejects unsafe field paths and duplicate IDs', () => {
  const sync = createSelectionSync({ web: view('copy') });
  assert.throws(() => sync.setProjections({ web: view('copy', 'copy') }), /unique/);
  const badField = view({ id: 'copy', slots: { title: bound('doc.__proto__.title') } });
  assert.throws(() => sync.setProjections({ web: badField }), /safe Document Field path/);
});
