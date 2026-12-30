// The link graph reads trees, contexts and graphs as own data, once per (object, key) per call, within a budget, and
// leans on no built-in a page can replace. Schema as in link-graph.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as linkGraph from './link-graph.js';

// Hostile inputs are no LinkGraph or DocSchema, so the calls take any value.
/** @type {any} */ const any = linkGraph;
const { extractLinkGraph, lowerLinkFootnotes, validateLinkGraph } = any;

// What `fn` returns, or what it throws.
function outcome(fn) {
  try {
    return fn();
  } catch (error) {
    return { threw: `${error?.name}: ${error?.message}` };
  }
}

test('nesting past the deepest level walked is not walked, and never overflows the stack', () => {
  /** @type {any} */ let tree = { type: 'link', href: '/deepest' };
  for (let at = 0; at < 100000; at += 1) tree = { blocks: [tree] };
  assert.deepEqual(outcome(() => extractLinkGraph(tree)), { anchors: [], links: [] });
});

test('cache hits, holes and primitives spend the budget too, so a list repeated in a list cannot read on', () => {
  const shared = Array(65535);
  const graph = extractLinkGraph([...Array(17).fill(shared), { type: 'link', href: '/after' }]);
  assert.deepEqual(graph, { anchors: [], links: [] });
});
