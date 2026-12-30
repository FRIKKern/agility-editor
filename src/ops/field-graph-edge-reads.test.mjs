import { throws } from 'node:assert/strict';
import test from 'node:test';
import { buildFieldGraph, planFieldCascade } from './field-graph.js';

const field = (name, type = 'string') => ({ name, type, title: name });
const schema = (...fields) => ({ type: 'article', fields });
const section = (...blocks) => ({ type: 'section', id: 'article', blocks });
const bound = (id, name) => ({ id, type: 'text', text: 'Copy', binding: { field: name } });
/** @param {RegExp} why */
const stopped = (why) => (/** @type {unknown} */ error) => error instanceof Error
  && Reflect.get(error, 'code') === 'graph-data' && why.test(error.message);

test('the doc walk keeps the depth cap', () => {
  const graph = buildFieldGraph(schema(field('title')), { web: section(bound('hero', 'title')) });
  const path = Array.from({ length: 260 }, () => 'a');
  /** @type {Record<string, unknown>} */ let doc = {};
  for (let i = 0; i < 260; i++) doc = { a: doc };
  throws(() => planFieldCascade(graph, { kind: 'rename', field: 'title', to: path.join('.') }, doc),
    stopped(/nests deeper/));
});
