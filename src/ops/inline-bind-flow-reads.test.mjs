import assert from 'node:assert/strict';
import test from 'node:test';
import { planInlineBindFlow } from './inline-bind-flow.js';
import { OpRefused } from './place.js';

/** @typedef {Parameters<typeof planInlineBindFlow>[0]} State */
/** @typedef {Record<string, unknown>} Rec */

/** @returns {State} */
function fixture() {
  const section = (id, heading) => ({ id, blocks: [
    { id: 'selected', type: 'heading', heading },
    { id: 'peer', type: 'text', text: 'Other content' },
  ] });
  return { schema: { type: 'page', fields: [] }, doc: {}, surfaces: {
    web: section('wide', 'Source title'), email: section('message', 'Message title'), tui: section('cell', 'Pane'),
  } };
}

const refuse = (code) => (error) => error instanceof OpRefused && error.code === code;
const KINDS = ['get', 'has', 'set', 'getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'defineProperty',
  'deleteProperty', 'apply', 'construct', 'isExtensible', 'preventExtensions', 'setPrototypeOf'];

/** Wraps every object of `value` in a proxy that counts each trap it runs, per object and kind.
 * @param {unknown} value @param {Map<string, number>} counts */
function watched(value, counts, seen = new Map(), path = '$') {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  /** @type {ProxyHandler<object>} */ const handler = {};
  for (const kind of KINDS) {
    handler[kind] = (...args) => {
      const key = `${path} ${kind}${kind === 'getOwnPropertyDescriptor' ? `[${String(args[1])}]` : ''}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return Reflect[kind](...args);
    };
  }
  const proxy = new Proxy(value, handler);
  seen.set(value, proxy);
  for (const key of Object.keys(value)) value[key] = watched(value[key], counts, seen, `${path}.${key}`);
  return proxy;
}

test('an accessor outside the document is refused unrun, and no planted prototype member is asked', () => {
  let runs = 0;
  const state = fixture();
  Object.defineProperty(state.surfaces.email.blocks[1], 'text', { enumerable: true, get() { runs++; return 'x'; } });
  assert.throws(() => planInlineBindFlow(state, 'selected'), refuse('field-state'));
  const planted = ['bindable', 'editable', 'locked', 'readOnly', 'boundFieldRefs', 'fields'];
  const plain = fixture(), tx = planInlineBindFlow(plain, 'selected', {}), after = tx.apply(plain);
  for (const key of planted) Object.defineProperty(Object.prototype, key, { configurable: true, get() { runs++; } });
  try {
    assert.equal(planInlineBindFlow(fixture(), 'selected', {}).preview().field.name, 'source_title');
    // Undo reads the schema's fields as own data, never through the prototype.
    const schema = Object.create(Object.getPrototypeOf(after.schema));
    for (const [key, value] of Object.entries(after.schema)) if (key !== 'fields') schema[key] = value;
    assert.throws(() => tx.inverse({ ...after, schema }), refuse('field-schema'));
  } finally {
    for (let i = 0; i < planted.length; i++) delete Object.prototype[planted[i]];
  }
  assert.throws(() => planInlineBindFlow(fixture(), 'selected', /** @type {never} */ ({ type: {} })),
    refuse('field-type'));
  assert.throws(() => planInlineBindFlow(fixture(), 'selected', /** @type {never} */ ({ label: Object.create(null) })),
    refuse('field-label'));
  assert.equal(runs, 0);
});
