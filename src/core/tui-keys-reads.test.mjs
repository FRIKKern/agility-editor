// The terminal key router reads its section, options, bindings, key inputs and focus state as own data, once per
// call, with built-ins taken at load: a planted prototype member, a getter, a revoked or throwing proxy, a list that
// is not exact, a cycle, a shared chain or a replaced built-in cannot steer a route. Every fixture is synthetic, and
// every global change is undone in finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTuiKeyRouter } from './tui-keys.js';

/** A synthetic Web section. */
function guide() {
  return loose({
    type: 'section', id: 'guide', blocks: [
      { id: 'title', type: 'heading', level: 1, text: 'Island guide' },
      { id: 'sail', type: 'action', binding: { field: 'travel.booking', mode: 'link' } },
      { id: 'intro', type: 'paragraph' },
    ],
    layout: { mode: 'place', frames: { wide: { cols: 24, ref: true, places: {
      title: { area: [1, 1, 2, 7] }, sail: { area: [1, 7, 2, 25] }, intro: { area: [3, 1, 4, 25] },
    } } } },
  });
}

/** The value, untyped: fixtures here are deliberately not the shapes the types promise. */
function loose(value) {
  return value;
}

// Called untyped, so a fixture may break the shapes the router's types promise.
const routerFor = loose(createTuiKeyRouter);

test('a cycle is cut, and a copy cut short on one path is never reused on another', () => {
  const x = loose({}), s = loose({ x });
  x.s = s;
  const state = { blockId: null, bindingPath: null, scrollTop: 0, stage: 1, note: { a: x, b: s } };
  const kept = loose(routerFor(guide()).dispatch('F9', loose(state)).state);
  assert.notEqual(kept.note, state.note);
  assert.equal(kept.note.a.s.x, undefined);
  assert.equal(typeof kept.note.b.x, 'object');
  assert.equal(kept.note.b.x.s, undefined);
});

test('a shared chain with a cycle under it and a very deep chain both end', () => {
  let node = loose({});
  const root = node;
  for (let i = 0; i < 40; i++) {
    const next = {};
    node.l = next;
    node.r = next;
    node = next;
  }
  node.back = root;
  const started = Date.now();
  const router = routerFor(guide());
  const step = router.dispatch('Tab', loose({ blockId: null, scrollTop: 0, stage: 1, note: root }));
  assert.equal(step.state.blockId, 'title');
  assert.ok(Date.now() - started < 10000);
  let deep = loose({});
  for (let i = 0; i < 100000; i++) deep = { deep };
  assert.equal(router.dispatch('Tab', loose({ blockId: null, stage: 1, deep })).state.blockId, 'title');
});
