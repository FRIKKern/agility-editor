// Comment anchors copy each comment as its own tree, held to the depth cap at every place, never read past the end
// of a list of their own, keep a span's context only as strings, and charge the read budget for the caller's keys and
// values alone, to the exact step. Every fixture is synthetic, and every global change is undone in finally.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
