import { equal, throws } from 'node:assert/strict';
import test from 'node:test';
import { buildFieldGraph, planFieldCascade } from './field-graph.js';
import { MAX_STEPS } from './field-graph-read.js';

const field = (name, type = 'string') => ({ name, type, title: name });
const schema = (...fields) => ({ type: 'article', fields });
const section = (...blocks) => ({ type: 'section', id: 'article', blocks });
const bound = (id, name) => ({ id, type: 'text', text: 'Copy', binding: { field: name } });
/** @param {RegExp} why */
const stopped = (why) => (/** @type {unknown} */ error) => error instanceof Error
  && Reflect.get(error, 'code') === 'graph-data' && why.test(error.message);

test('the doc walk keeps the depth cap and a replaced structuredClone is never called', () => {
  const graph = buildFieldGraph(schema(field('title')), { web: section(bound('hero', 'title')) });
  const path = Array.from({ length: 260 }, () => 'a');
  /** @type {Record<string, unknown>} */ let doc = {};
  for (let i = 0; i < 260; i++) doc = { a: doc };
  throws(() => planFieldCascade(graph, { kind: 'rename', field: 'title', to: path.join('.') }, doc),
    stopped(/nests deeper/));
  const live = structuredClone;
  try {
    globalThis.structuredClone = () => { throw new Error('live structuredClone'); };
    const plan = planFieldCascade(graph, { kind: 'rename', field: 'title', to: 'heading' });
    equal(plan.schema?.fields[0].name, 'heading');
    equal(buildFieldGraph(schema(field('title'))).schema.fields.length, 1);
  } finally {
    globalThis.structuredClone = live;
  }
  equal(MAX_STEPS > 0, true);
});
