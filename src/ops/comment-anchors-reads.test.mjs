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
/** @param {unknown} error */
const named = (error) => error instanceof Error && !/proxy|revoked|Maximum call stack|undefined/i.test(error.message)
  && /comment|Comment/.test(error.message);

/** A proxy over `target` that tallies each trap per call: keys listed, each key described, and any get.
 * @param {object} target @param {Record<string, number>} tally @param {string} name */
function counted(target, tally, name) {
  const bump = (/** @type {string} */ key) => { tally[key] = (tally[key] ?? 0) + 1; };
  return new Proxy(target, {
    ownKeys: (t) => (bump(`${name}:keys`), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (bump(`${name}:describe:${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
    get: (t, k, rcv) => (bump(`${name}:get`), Reflect.get(t, k, rcv)),
    has: (t, k) => (bump(`${name}:has`), Reflect.has(t, k)),
    getPrototypeOf: (t) => (bump(`${name}:prototype`), Reflect.getPrototypeOf(t)),
  });
}

/** Every trap ran at most once and no get, has or prototype read ran. @param {Record<string, number>} tally */
function once(tally) {
  assert.ok(Object.keys(tally).length > 0, 'the proxies were read');
  for (const [key, n] of Object.entries(tally)) {
    assert.ok(!/:(get|has|prototype)$/.test(key), `${key} ran`);
    assert.equal(n, 1, `${key} ran ${n} times`);
  }
}

test('each object is read once per call, a proxy shared between payload and options included', () => {
  /** @type {Record<string, number>} */ const tally = Object.create(null);
  const body = counted(paragraph('body', 'one two three'), tally, 'body');
  const shared = counted({ blocks: counted([body], tally, 'list') }, tally, 'shared');
  const anchor = counted({ kind: 'range', spans: [{ blockId: 'body', start: 4, end: 7, quote: 'two',
    prefix: 'one ', suffix: ' three' }] }, tally, 'anchor');
  const comments = counted([counted(thread('c', anchor), tally, 'comment')], tally, 'comments');
  for (let round = 0; round < 2; round++) {
    for (const key of Object.keys(tally)) delete tally[key];
    const [moved] = reanchorComments(comments, shared, shared, shared);
    once(tally);
    assert.deepEqual(moved.anchor.spans.map(({ quote }) => quote), ['two']);
    for (const key of Object.keys(tally)) delete tally[key];
    const { comments: [projected] } = projectCommentAnchors(comments, shared, 'mail', shared, shared);
    once(tally);
    assert.equal(projected.orphaned, undefined);
  }
  for (const key of Object.keys(tally)) delete tally[key];
  const both = counted({ ...paragraph('both', 'hello'), start: 1, end: 3 }, tally, 'both');
  assert.deepEqual(createCommentAnchor(both, both).spans[0].quote, 'el');
  once(tally);
});

test('planted Object.prototype getters and replaced built-ins decide nothing', () => {
  const body = paragraph('body', 'hi flat world');
  const comments = [thread('r', createCommentAnchor(body, { start: 3, end: 7 })),
    thread('b', createCommentAnchor(body))];
  const before = page(body), after = page(paragraph('body', 'hello flat world'));
  const expected = [reanchorComments(comments, before, after), projectCommentAnchors(comments, before, 'tui', after)];
  const keys = ['lineage', 'edits', 'field', 'orphaned', 'content', 'caption', 'label', 'binding', 'heading', '0'];
  const saved = { slice: String.prototype.slice, indexOf: String.prototype.indexOf, max: Math.max,
    map: Array.prototype.map, join: Array.prototype.join, iterator: Array.prototype[Symbol.iterator],
    clone: globalThis.structuredClone, safe: Number.isSafeInteger };
  let ran = 0, got;
  try {
    for (const key of keys) Object.defineProperty(Object.prototype, key, { configurable: true, get() { ran++; } });
    String.prototype.slice = () => 'X';
    String.prototype.indexOf = () => -1;
    Math.max = () => 0;
    Array.prototype.map = () => [];
    Array.prototype.join = () => 'X';
    Array.prototype[Symbol.iterator] = function* () {};
    globalThis.structuredClone = () => ({});
    Number.isSafeInteger = () => false;
    got = [reanchorComments(comments, before, after), projectCommentAnchors(comments, before, 'tui', after)];
  } finally {
    Object.assign(Array.prototype, { map: saved.map, join: saved.join, [Symbol.iterator]: saved.iterator });
    for (let i = 0; i < keys.length; i++) delete Object.prototype[keys[i]];
    Object.assign(String.prototype, { slice: saved.slice, indexOf: saved.indexOf });
    Math.max = saved.max;
    globalThis.structuredClone = saved.clone;
    Number.isSafeInteger = saved.safe;
  }
  assert.equal(ran, 0);
  assert.deepEqual(got, expected);
  assert.equal(Array.prototype.length, 0);
});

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

test('revoked and throwing proxies are refused by name, never as a raw TypeError', () => {
  const body = paragraph('body', 'text');
  const comments = [thread('b', createCommentAnchor(body))];
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const trap = () => { throw new TypeError('trap'); };
  const throwing = new Proxy({}, { ownKeys: trap, get: trap, getOwnPropertyDescriptor: trap });
  const calls = [
    () => reanchorComments(comments, revoked, page(body)),
    () => reanchorComments([revoked], page(body), page(body)),
    () => reanchorComments(comments, page(body), page(body), { lineage: revoked }),
    () => reanchorComments(comments, page(body), page(body), { lineage: new Proxy(new Map(), {}) }),
    () => projectCommentAnchors(comments, throwing, 'web', page(body)),
    () => createCommentAnchor(body, throwing),
    () => createCommentAnchor(revoked),
  ];
  for (const call of calls) assert.throws(call, named);
});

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
