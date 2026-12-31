import { deepEqual, equal, throws } from 'node:assert/strict';
import test from 'node:test';
import { buildFieldGraph, planFieldCascade } from './field-graph.js';
import { MAX_STEPS } from './field-graph-read.js';

const field = (name, type = 'string') => ({ name, type, title: name });
const schema = (...fields) => ({ type: 'article', fields });
const section = (...blocks) => ({ type: 'section', id: 'article', blocks });
const bound = (id, name) => ({ id, type: 'text', text: 'Copy', binding: { field: name } });
const graphData = { name: 'OpRefused', code: 'graph-data' };
/** @param {RegExp} why */
const stopped = (why) => (/** @type {unknown} */ error) => error instanceof Error
  && Reflect.get(error, 'code') === 'graph-data' && why.test(error.message);
/** @param {unknown} value @returns {import('./field-graph.js').Change} */
const asChange = (value) => /** @type {import('./field-graph.js').Change} */ (value);

/** A proxy over `target` that counts each trap it runs. */
function counted(target, counts = { ownKeys: 0, describe: 0, get: 0 }) {
  const proxy = new Proxy(target, {
    ownKeys(t) { counts.ownKeys++; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { counts.describe++; return Reflect.getOwnPropertyDescriptor(t, k); },
    get(t, k, r) { counts.get++; return Reflect.get(t, k, r); },
  });
  return { proxy, counts };
}

test('a getter on the schema, the surfaces, the change or the doc never runs', () => {
  const hits = { count: 0 };
  const getter = (value) => ({ get() { hits.count++; return value; }, enumerable: true });
  const fields = Object.defineProperty(schema(), 'type', getter('article'));
  throws(() => buildFieldGraph(fields), graphData);
  const surfaces = Object.defineProperty({}, 'web', getter(section()));
  throws(() => buildFieldGraph(schema(), surfaces), graphData);
  const graph = buildFieldGraph(schema(field('title')), { web: section(bound('hero', 'title')) });
  const change = Object.defineProperty({ kind: 'rename' }, 'field', getter('title'));
  throws(() => planFieldCascade(graph, asChange(change)), graphData);
  const doc = Object.defineProperty({}, 'story', getter({}));
  const plan = planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'story' }, doc);
  deepEqual(plan.findings.map(({ code }) => code), ['field-value-exists']);
  const nested = { story: Object.defineProperty({}, 'heading', getter('')) };
  const deep = planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'story.heading' }, nested);
  deepEqual(deep.findings.map(({ code }) => code), ['field-value-exists']);
  equal(hits.count, 0);
});

test('an inherited member never answers for a block, the surfaces or the doc', () => {
  const names = ['binding', 'intent', 'blocks', 'web', 'title'];
  const values = [{ field: 'title' }, { boundFieldRefs: ['title'] }, [bound('ghost', 'title')], section(), 'x'];
  try {
    for (let i = 0; i < names.length; i++)
      Object.defineProperty(Object.prototype, names[i], { value: values[i], configurable: true, writable: true });
    const graph = buildFieldGraph(schema(field('title')), { web: { blocks: [{ id: 'plain', type: 'text' }] } });
    deepEqual([...graph.byElement.web.keys()], ['plain']);
    deepEqual(graph.byField.get('title'), []);
    deepEqual(graph.orphanFields, ['title']);
    const plan = planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'heading' }, {});
    deepEqual(plan.findings, []);
  } finally {
    for (const name of names) delete Object.prototype[name];
  }
});

test('the graph is built without a live Array, Set, Map or String member called from these files', () => {
  const saved = [], from = [];
  const ours = /field-graph(?:-read|-build)?\.js:/;
  const swap = (owner, key) => {
    const entry = Object.getOwnPropertyDescriptor(owner, key), live = entry.value;
    saved[saved.length] = [owner, key, entry];
    Object.defineProperty(owner, key, { configurable: true, writable: true, value: function (...args) {
      const caller = new Error().stack.split('\n')[2];
      if (ours.test(caller)) from[from.length] = `${String(key)} ${caller.trim()}`;
      return Reflect.apply(live, this, args);
    } });
  };
  const fields = schema(field('title'), field('summary'));
  const web = section({ ...bound('hero', 'title'), intent: { boundFieldRefs: ['summary'] } }, bound('teaser', 'title'));
  const before = buildFieldGraph(fields, { web });
  /** @type {[object, (string | symbol)[]][]} */
  const swaps = [[Array.prototype, ['map', 'flatMap', 'filter', 'push', 'pop', 'forEach', 'includes', Symbol.iterator]],
    [Set.prototype, [Symbol.iterator, 'keys', 'has', 'add']], [Map.prototype, [Symbol.iterator, 'keys', 'get', 'set']],
    [String.prototype, ['trim', 'startsWith']]];
  const shown = ['orphanFields', 'danglingFields', 'conflicts', 'findings', 'schema'];
  let after;
  try {
    for (let i = 0; i < swaps.length; i++)
      for (let j = 0; j < swaps[i][1].length; j++) swap(swaps[i][0], swaps[i][1][j]);
    after = buildFieldGraph(fields, { web });
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) Object.defineProperty(saved[i][0], saved[i][1], saved[i][2]);
  }
  deepEqual(from, []);
  for (let i = 0; i < shown.length; i++) equal(JSON.stringify(after[shown[i]]), JSON.stringify(before[shown[i]]));
  equal(after.byField.get('title').length, 2);
});

test('each object is read once per call, a shared one included', () => {
  const { proxy, counts } = counted({ boundFieldRefs: ['title'] });
  const web = section({ ...bound('a', 'title'), intent: proxy }, { ...bound('b', 'title'), intent: proxy });
  const graph = buildFieldGraph(schema(field('title')), { web });
  deepEqual(graph.byField.get('title').map(({ id }) => id), ['a', 'b']);
  equal(counts.ownKeys, 1);
  equal(counts.describe, 1);
  equal(counts.get, 0);
  const doc = counted({ story: { heading: 'Old' } });
  const plan = planFieldCascade(graph, { kind: 'type-change', field: 'title', type: 'number' }, doc.proxy);
  equal(plan.kind, 'type-change');
  deepEqual([doc.counts.ownKeys, doc.counts.get], [1, 0]);
});

test('a callable is refused before any trap runs', () => {
  const counts = { ownKeys: 0, describe: 0, get: 0 };
  const callable = () => counted(Object.assign(function block() {}, { id: 'x', type: 'text' }), counts).proxy;
  throws(() => buildFieldGraph(schema(), { web: section(callable()) }), graphData);
  throws(() => buildFieldGraph(callable()), graphData);
  throws(() => buildFieldGraph(schema(), callable()), graphData);
  throws(() => buildFieldGraph(schema(), { web: callable() }), { code: 'surface' });
  const graph = buildFieldGraph(schema(field('title')));
  throws(() => planFieldCascade(graph, callable()), graphData);
  throws(() => planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'x' }, callable()), graphData);
  deepEqual(counts, { ownKeys: 0, describe: 0, get: 0 });
});

test("a trap's throw is a graph-data refusal, and it fires once per call", () => {
  let calls = 0;
  const angry = new Proxy({}, { ownKeys() { calls++; throw new Error('trap'); } });
  const web = section({ id: 'a', type: 'text', intent: angry }, { id: 'b', type: 'text', intent: angry });
  throws(() => buildFieldGraph(schema(), { web }), graphData);
  equal(calls, 1);
});

test('every own key is charged, symbols and hidden keys included', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_STEPS + 8 }, () => Symbol('k'));
  const wide = new Proxy({}, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor() { described++; return { value: 1, enumerable: false, configurable: true }; },
  });
  throws(() => buildFieldGraph(schema(), { web: section({ id: 'a', type: 'text', intent: wide }) }),
    stopped(/takes more than/));
  equal(described < MAX_STEPS, true);
});

test('a shared list is charged its length on every path to it', () => {
  const shared = [];
  const extra = (n) => Array.from({ length: n }, () => shared);
  const wide = (n) => ({ ...schema(), extra: extra(n) });
  const other = (/** @type {unknown} */ error) => Reflect.get(Object(error), 'code') !== 'graph-data';
  throws(() => buildFieldGraph(wide(Math.floor(MAX_STEPS * 0.3))), other);
  throws(() => buildFieldGraph(wide(Math.floor(MAX_STEPS * 0.34))), stopped(/takes more than/));
});

test('a shared DAG is charged on each path and the budget is per call', () => {
  const dag = (levels) => {
    let node = {};
    for (let i = 0; i < levels; i++) node = { left: node, right: node };
    return node;
  };
  throws(() => buildFieldGraph(schema(), { web: section({ id: 'a', type: 'text', extra: dag(21) }) }), graphData);
  for (let i = 0; i < 3; i++)
    equal(buildFieldGraph(schema(), { web: section({ id: 'a', type: 'text', extra: dag(16) }) }).findings.length, 0);
});

test("a list's length counts one level deeper than a record's keys", () => {
  const nest = (leaf, levels) => {
    let node = leaf;
    for (let i = 0; i < levels; i++) node = { inner: node };
    return node;
  };
  const web = (leaf) => ({ blocks: [{ id: 'a', type: 'text', extra: nest(leaf, 254) }] });
  equal(buildFieldGraph(schema(), { web: web({}) }).byElement.web.size, 1);
  throws(() => buildFieldGraph(schema(), { web: web([]) }),
    stopped(/nests deeper/));
});

test('lists must be exact and records plain', () => {
  const holey = [bound('a', 'title')];
  holey.length = 2;
  throws(() => buildFieldGraph(schema(field('title')), { web: { blocks: holey } }), graphData);
  const tagged = Object.assign([bound('a', 'title')], { extra: 1 });
  throws(() => buildFieldGraph(schema(field('title')), { web: { blocks: tagged } }), graphData);
  throws(() => buildFieldGraph(schema(), { web: section({ id: 'a', type: 'text', when: new Date(0) }) }), graphData);
  const cycle = { id: 'a', type: 'text' };
  cycle.self = cycle;
  throws(() => buildFieldGraph(schema(), { web: section(cycle) }), graphData);
});

test('the result is plain data with the same shape as before', () => {
  const fields = schema(field('title'));
  const graph = buildFieldGraph(Object.assign(Object.create(null), fields), { web: section(bound('hero', 'title')) });
  equal(Object.getPrototypeOf(graph.schema), Object.prototype);
  deepEqual(graph.schema, fields);
  equal(graph.byElement.web instanceof Map, true);
  deepEqual(graph.byElement.web.get('hero').edges.map(({ token }) => token), ['doc.title']);
});
