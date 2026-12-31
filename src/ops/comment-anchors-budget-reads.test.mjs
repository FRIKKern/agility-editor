// Comment anchors copy each comment as its own tree, held to the depth cap at every place, never read past the end
// of a list of their own, keep a span's context only as strings, and charge the read budget for the caller's keys and
// values alone, to the exact step. Every fixture is synthetic, and every global change is undone in finally.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STEPS } from './comment-anchors-read.js';
import * as anchors from './comment-anchors.js';

/** @typedef {{ blockId: string, start: number, end: number, quote: string }} Span */
/** @typedef {{ kind?: string, spans: Span[] }} Anchor */
/** @typedef {{ anchor: Anchor, orphaned?: string, replies?: { body: string }[] }} Moved */
// Hostile input is the point, so the calls take anything.
const createCommentAnchor = /** @type {(block: unknown, range?: unknown) => Anchor} */ (
  /** @type {unknown} */ (anchors.createCommentAnchor));
const reanchorComments = /** @type {(...args: unknown[]) => Moved[]} */ (
  /** @type {unknown} */ (anchors.reanchorComments));
const projectCommentAnchors = /** @type {(...args: unknown[]) => { comments: Moved[] }} */ (
  /** @type {unknown} */ (anchors.projectCommentAnchors));

const paragraph = (/** @type {string} */ id, /** @type {string} */ text) => ({ id, type: 'paragraph', text });
const page = (/** @type {unknown[]} */ ...blocks) => ({ blocks });
/** @param {Anchor} anchor */
const ranges = (anchor) => anchor.spans.map(({ blockId, start, end, quote }) => [blockId, start, end, quote]);

test('each comment is its own tree copy: a shared part is not shared out, and every place is held to the cap', () => {
  const body = paragraph('body', 'text');
  const anchor = createCommentAnchor(body);
  const replies = [{ body: 'Synthetic note.' }];
  const out = reanchorComments([{ id: 'a', anchor, replies }, { id: 'b', anchor, replies }], page(body), page(body));
  /** @type {{ body: string }[]} */ (out[0].replies)[0].body = 'Changed';
  assert.equal(/** @type {{ body: string }[]} */ (out[1].replies)[0].body, 'Synthetic note.');
  assert.equal(replies[0].body, 'Synthetic note.');
  assert.notEqual(out[0].anchor, out[1].anchor);

  let chain = /** @type {unknown} */ ('leaf');
  for (let i = 0; i < 300; i++) chain = [chain];
  let outer = chain;
  for (let i = 0; i < 300; i++) outer = [outer];
  assert.throws(() => reanchorComments([{ id: 'd', anchor, first: chain, again: outer }], page(body), page(body)),
    /Comment data nests deeper than 512 levels/);
});

test('a removed block is not found through an Array.prototype index getter', () => {
  const body = paragraph('body', 'text');
  const comments = [{ id: 'b', anchor: createCommentAnchor(body) }];
  let ran = 0, got;
  try {
    const fake = { id: 'body', text: '' };
    Object.defineProperty(Array.prototype, 0, { configurable: true, get: () => (ran++, fake) });
    got = reanchorComments(comments, page(body), page(paragraph('other', 'text')));
  } finally {
    delete Array.prototype[0];
    Array.prototype.length = 0;
  }
  assert.equal(ran, 0);
  assert.deepEqual(got, [{ ...comments[0], orphaned: 'block-missing' }]);
  assert.equal(Array.prototype.length, 0);
});

test('a span keeps its context only as strings: a proxy or missing prefix or suffix is no context', () => {
  const body = paragraph('body', 'left quote right');
  let ran = 0;
  // Copying the comment lists the proxy's keys once; nothing may measure or convert it.
  const hostile = new Proxy({}, { get: () => (ran++, 3) });
  const span = { blockId: 'body', start: 5, end: 10, quote: 'quote', prefix: hostile };
  const comments = [{ id: 'r', anchor: { kind: 'range', spans: [span] } }];
  const output = page(paragraph('body', 'x left quote right'));
  const { comments: [moved] } = projectCommentAnchors(comments, page(body), 'mail', output);
  assert.equal(ran, 0);
  assert.deepEqual(ranges(moved.anchor), [['body', 7, 12, 'quote']]);
  const [rebased] = reanchorComments(comments, page(body), output);
  assert.deepEqual(ranges(rebased.anchor), [['body', 7, 12, 'quote']]);
  assert.equal(ran, 0);
});

test('a list whose own keys come back in reverse order still reads as the same list', () => {
  const body = paragraph('body', 'text');
  const blocks = new Proxy([body], { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  const [kept] = reanchorComments([{ id: 'b', anchor: createCommentAnchor(body) }], { blocks }, page(body));
  assert.deepEqual(kept.anchor, { kind: 'block', blockId: 'body' });
});

test('the budget charges every caller key and visit to the exact step, and none of the module\'s own work', () => {
  const keys = Array.from({ length: STEPS }, (_, i) => `k${i}`);
  /** @param {number} n */
  const wide = (n) => new Proxy({}, { ownKeys: () => keys.slice(0, n), getOwnPropertyDescriptor: () => undefined });
  const over = new RegExp(`more than ${STEPS} read steps`);
  // A block of 2 keys and its 4 visits, a missing binding, the text's visit and memo hit, and its missing parts: 12.
  const made = /** @type {{ blockId?: string }} */ (
    createCommentAnchor({ id: 'w', type: 'paragraph', text: wide(STEPS - 12) }));
  assert.equal(made.blockId, 'w');
  assert.throws(() => createCommentAnchor({ id: 'w', type: 'paragraph', text: wide(STEPS - 11) }), over);
  const body = paragraph('body', 'hi flat world');
  const anchor = createCommentAnchor(body, { start: 3, end: 7 });
  // The same 65 caller steps whether or not the text changed: an inferred edit and the fallback lineage are free.
  for (const text of ['hello flat world', 'hi flat world']) {
    /** @param {number} n */
    const call = (n) =>
      reanchorComments([{ id: 'c', anchor, meta: wide(n) }], page(body), page(paragraph('body', text)));
    assert.deepEqual(ranges(call(STEPS - 65)[0].anchor)[0][3], 'flat');
    assert.throws(() => call(STEPS - 64), over);
  }
  assert.equal(Array.prototype.length, 0);
});
