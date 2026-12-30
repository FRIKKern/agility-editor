// Comment anchors read their comments, snapshots, ranges, lineage and edits once per call as own data, with built-ins
// taken at load, and refuse unreadable, inexact, cyclic or oversized input by name. Every fixture is synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEPS } from './comment-anchors-read.js';
import * as anchors from './comment-anchors.js';

/** @typedef {{ kind?: string, spans: { quote: string }[] }} Anchor */
/** @typedef {{ anchor: Anchor, orphaned?: string, length?: number }} Moved */
// Hostile input is the point, so the calls take anything.
const createCommentAnchor = /** @type {(block: unknown, range?: unknown) => Anchor} */ (
  /** @type {unknown} */ (anchors.createCommentAnchor));
const reanchorComments = /** @type {(...args: unknown[]) => Moved[]} */ (
  /** @type {unknown} */ (anchors.reanchorComments));
const projectCommentAnchors = /** @type {(...args: unknown[]) => { comments: Moved[] }} */ (
  /** @type {unknown} */ (anchors.projectCommentAnchors));

const paragraph = (/** @type {string} */ id, /** @type {string} */ text) => ({ id, type: 'paragraph', text });
const page = (/** @type {unknown[]} */ ...blocks) => ({ blocks });
const thread = (/** @type {string} */ id, /** @type {unknown} */ anchor) =>
  ({ id, anchor, resolved: false, replies: [{ body: 'Synthetic note.' }] });

test('cycles, deep nesting, shared chains and oversized key lists are refused against the step budget', () => {
  const body = paragraph('body', 'text');
  const comments = [thread('b', createCommentAnchor(body))];
  /** @type {unknown[]} */ const loop = ['a'];
  loop.push(loop);
  assert.throws(() => createCommentAnchor({ id: 'c', text: loop }), /Comment data contains a cycle/);
  const looped = { id: 'x', anchor: { kind: 'block', blockId: 'body' } };
  Object.assign(looped, { self: looped });
  assert.throws(() => reanchorComments([looped], page(body), page(body)), /Comment data contains a cycle/);
  let deep = /** @type {unknown} */ ('a');
  for (let i = 0; i < 600; i++) deep = [deep];
  assert.throws(() => createCommentAnchor({ id: 'd', text: deep }), /nests deeper than/);
  let shared = /** @type {unknown} */ ('a');
  for (let i = 0; i < 21; i++) shared = [shared, shared];
  assert.throws(() => createCommentAnchor({ id: 's', text: shared }), new RegExp(`more than ${STEPS} read steps`));
  const many = Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, { ownKeys: () => many, getOwnPropertyDescriptor: () => undefined });
  assert.throws(() => createCommentAnchor({ id: 'w', text: wide }), new RegExp(`more than ${STEPS} read steps`));
  assert.throws(() => reanchorComments(comments, page(body), page(body), wide), /read steps/);
  assert.equal(Array.prototype.length, 0);
});
