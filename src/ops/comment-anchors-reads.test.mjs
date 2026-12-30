// Comment anchors read their comments, snapshots, ranges, lineage and edits once per call as own data, with built-ins
// taken at load, and refuse unreadable, inexact, cyclic or oversized input by name. Every fixture is synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('a list reads only when its own keys and length agree exactly; a record keeps its own length', () => {
  const body = paragraph('body', 'text');
  const comments = [thread('b', createCommentAnchor(body))];
  let getter = 0;
  const withSymbol = Object.assign([body], { [Symbol('extra')]: 1 });
  const accessor = Object.defineProperty([], 0, { enumerable: true, get: () => (getter++, body) });
  const holey = [body, , body];
  const lying = new Proxy([body], { getOwnPropertyDescriptor: (t, k) => k === 'length'
    ? { value: 2, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k) });
  const arrayLike = { 0: body, length: 1 };
  for (const blocks of [withSymbol, accessor, holey, lying, arrayLike]) {
    assert.throws(() => reanchorComments(comments, { blocks }, page(body)), /Comment snapshots need a list of blocks/);
  }
  assert.equal(getter, 0);
  const [kept] = reanchorComments([{ ...comments[0], length: 7 }], page(body), page(body));
  assert.equal(kept.length, 7);
});

test('cycles and deep nesting are refused', () => {
  const body = paragraph('body', 'text');
  /** @type {unknown[]} */ const loop = ['a'];
  loop.push(loop);
  assert.throws(() => createCommentAnchor({ id: 'c', text: loop }), /Comment data contains a cycle/);
  const looped = { id: 'x', anchor: { kind: 'block', blockId: 'body' } };
  Object.assign(looped, { self: looped });
  assert.throws(() => reanchorComments([looped], page(body), page(body)), /Comment data contains a cycle/);
  let deep = /** @type {unknown} */ ('a');
  for (let i = 0; i < 600; i++) deep = [deep];
  assert.throws(() => createCommentAnchor({ id: 'd', text: deep }), /nests deeper than/);
});
