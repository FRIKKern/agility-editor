import { deepEqual, equal, throws } from 'node:assert/strict';
import test from 'node:test';
import { buildFieldGraph, planFieldCascade } from './field-graph.js';

const field = (name, type = 'string') => ({ name, type, title: name });
const schema = (...fields) => ({ type: 'article', fields });
const section = (...blocks) => ({ type: 'section', id: 'article', blocks });
const bound = (id, name) => ({ id, type: 'text', text: 'Copy', binding: { field: name } });
/** @param {RegExp} why */
const stopped = (why) => (/** @type {unknown} */ error) => error instanceof Error
  && Reflect.get(error, 'code') === 'graph-data' && why.test(error.message);
/** @param {unknown} value @returns {import('./field-graph.js').Change} */
const asChange = (value) => /** @type {import('./field-graph.js').Change} */ (value);

/** Plants `entries` on `owner` for the body, then removes them. @param {object} owner
 * @param {[PropertyKey, PropertyDescriptor][]} entries @param {() => void} body */
function planted(owner, entries, body) {
  try {
    for (const [key, entry] of entries) Object.defineProperty(owner, key, { configurable: true, ...entry });
    body();
  } finally {
    for (const [key] of entries) delete owner[key];
  }
}

test('inherited refs, blocked, entry and Array.prototype members never answer', () => {
  const fields = schema(field('title'), field('story'));
  const web = section({ id: 'plain', type: 'text' }, bound('hero', 'title'));
  const hits = { count: 0 };
  const getter = (value) => ({ get() { hits.count++; return value; } });
  planted(Object.prototype, [['refs', { value: ['title'], writable: true }], ['blocked', { value: true }],
    ['entry', { value: { value: 1 } }]], () => planted(Array.prototype, [[0, getter('title')],
    ['kind', getter('delete')], ['field', getter('title')]], () => {
    const graph = buildFieldGraph(fields, { web, email: { blocks: [{ id: 'plain', type: 'text' }] } });
    deepEqual(graph.byElement.web.get('plain').edges, []);
    deepEqual(graph.byElement.email.get('plain').edges, []);
    deepEqual(graph.byField.get('title').map(({ id }) => id), ['hero']);
    const plan = planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'heading' }, {});
    deepEqual(plan.findings, []);
    throws(() => planFieldCascade(graph, asChange([])), { code: 'binding-field' });
  }));
  equal(hits.count, 0);
});

test('a primitive change never reads a planted Object.prototype kind or field', () => {
  const graph = buildFieldGraph(schema(field('title')), { web: section(bound('hero', 'title')) });
  planted(Object.prototype, [['kind', { value: 'delete' }], ['field', { value: 'title' }]], () => {
    for (const change of [7, 'str', true, Symbol('change')])
      throws(() => planFieldCascade(graph, asChange(change)), { code: 'binding-field' });
  });
  throws(() => planFieldCascade(graph, asChange(null)), TypeError);
  throws(() => planFieldCascade(graph, asChange(undefined)), TypeError);
});

test('every sort comparison is charged', () => {
  const wide = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${n - i}`, i]));
  const web = (n) => section({ id: 'a', type: 'text', extra: wide(n) });
  equal(buildFieldGraph(schema(), { web: web(8192) }).byElement.web.size, 1);
  throws(() => buildFieldGraph(schema(), { web: web(131072) }), stopped(/takes more than/));
});

test('the doc walk keeps the depth cap', () => {
  const graph = buildFieldGraph(schema(field('title')), { web: section(bound('hero', 'title')) });
  const path = Array.from({ length: 260 }, () => 'a');
  /** @type {Record<string, unknown>} */ let doc = {};
  for (let i = 0; i < 260; i++) doc = { a: doc };
  throws(() => planFieldCascade(graph, { kind: 'rename', field: 'title', to: path.join('.') }, doc),
    stopped(/nests deeper/));
});
