// The terminal key router's copies stay bounded: an unreadable section projects as an empty one, a shared chain in a
// section or a state reaches the transform as a tree of bounded size, and simulate's own state never spends the
// per-call copy budget. Every fixture is synthetic, and nothing global is changed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTuiKeyRouter } from './tui-keys.js';

/** The value, untyped: fixtures here are deliberately not the shapes the types promise. */
function loose(value) {
  return value;
}

// Called untyped, so a fixture may break the shapes the router's types promise.
const routerFor = loose(createTuiKeyRouter);

/** A synthetic Web section, with `extra` own keys after its blocks and layout. */
function guide(extra = {}) {
  return loose({
    type: 'section', id: 'guide', blocks: [
      { id: 'title', type: 'heading', level: 1, text: 'Island guide' },
      { id: 'sail', type: 'action', binding: { field: 'travel.booking', mode: 'link' } },
      { id: 'intro', type: 'paragraph' },
    ],
    layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: {
      title: { area: [1, 1, 2, 7] }, sail: { area: [1, 7, 2, 25] }, intro: { area: [3, 1, 4, 25] },
    } } } },
    ...extra,
  });
}

/** A chain of `levels` objects, each holding the next twice: 2^levels paths over levels + 1 objects. */
function sharedChain(levels) {
  const root = loose({});
  let node = root;
  for (let i = 0; i < levels; i++) {
    const next = {};
    node.l = next;
    node.r = next;
    node = next;
  }
  return root;
}

/** How many objects a copy holds, counting each path, and whether an object is reached twice. */
function size(value) {
  const seen = new Set();
  let count = 0, shared = false;
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (item === null || typeof item !== 'object') continue;
    if (seen.has(item)) shared = true;
    seen.add(item);
    count++;
    for (const key of Reflect.ownKeys(item)) stack.push(item[key]);
  }
  return { count, shared };
}

test('a revoked, null or list section projects as an empty section instead of throwing a raw TypeError', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const section of [proxy, null, undefined, [], 'section']) {
    const router = routerFor(section);
    assert.deepEqual(router.findings, []);
    assert.equal(router.dispatch('Tab').effect?.type, 'exit-focus');
    assert.equal(router.dispatch('Ctrl+G').findings[0]?.code, 'binding-unavailable');
  }
});

test('an acyclic shared chain in a section reaches the transform as a bounded tree', () => {
  const started = Date.now();
  const router = routerFor(guide({ extra: sharedChain(40) }));
  assert.equal(router.dispatch('Tab').state.blockId, 'title');
  assert.ok(Date.now() - started < 20000);
  // The section spends the caller's copy budget; the router's own profile is read apart and keeps every shortcut.
  assert.deepEqual(router.findings, []);
  assert.equal(router.dispatch('Ctrl+P').effect?.type, 'toggle-preview');
  assert.deepEqual(router.dispatch('+').findings.map((f) => f.message),
    ['Focus an editable block supported by this profile to add a field.']);
});

test('an acyclic shared chain in a state copies as a tree of at most the per-call budget', () => {
  const router = routerFor(guide());
  const step = router.dispatch('Tab', loose({ blockId: null, scrollTop: 0, stage: 1, note: sharedChain(40) }));
  assert.equal(step.state.blockId, 'title');
  const { count, shared } = size(step.state.note);
  assert.ok(count > 1000 && count <= 100000, `copied ${count} objects`);
  assert.equal(shared, false);
  assert.notEqual(step.state.note.l, step.state.note.r);
});

test('many valid steps keep the state: simulate never spends the copy budget on its own state', () => {
  const keys = new Array(120002).fill('Tab');
  const note = { label: 'kept' };
  const state = loose({ blockId: null, bindingPath: null, scrollTop: 0, stage: 2, note });
  const run = routerFor(guide()).simulate(keys, state);
  assert.equal(run.steps.length, keys.length);
  assert.equal(run.state.blockId, 'sail');
  assert.equal(run.state.stage, 2);
  assert.equal(run.state.note.label, 'kept');
});
