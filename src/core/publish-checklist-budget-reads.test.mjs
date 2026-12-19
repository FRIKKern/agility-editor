import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './publish-checklist-read.js';
import { buildPublishChecklist, evaluatePublishGate } from './publish-checklist.js';

// Every visit, own key and memo hit is charged to the call's own budget, and a value's depth is checked on every
// visit, fresh or reused, so neither reuse nor traversal order slips past STEPS or DEPTH. Past either, a report is a
// report-data finding.

/** @param {string} surface @param {unknown[]} [issues] @param {boolean} [ok] */
const audit = (surface, issues = [], ok = true) => ({ surface, ok, issues });
/** @param {unknown[]} issues */
const input = (issues) => ({ checkpointId: 'cp', reports: { web: { checkpointId: 'cp', parity: audit('web') },
  email: { checkpointId: 'cp', parity: audit('email', issues, false), accessibility: audit('mail') },
  tui: { checkpointId: 'cp', parity: audit('tui'), accessibility: audit('tui') } } });
/** The email parity check's codes. @param {unknown[]} issues */
const emailParity = (issues) => {
  const blockers = evaluatePublishGate(buildPublishChecklist(input(issues))).blockers;
  const codes = [];
  for (const { surface, kind, code } of blockers) if (surface === 'email' && kind === 'parity') codes.push(code);
  return [...new Set(codes)];
};
/** A finding carrying `extra` at `a`. @param {Record<string, unknown>} [extra] */
const issue = (extra = {}) => ({ code: 'x', message: 'm', ...extra });
/** `inner` under `n` wrappers, at depth 2 + n once it sits at a finding's `a`.
 * @param {unknown} inner @param {number} n */
function wrap(inner, n) {
  let value = inner;
  for (let i = 0; i < n; i++) value = { n: value };
  return value;
}

test('memo hits alone drive a call past its budget: fresh keys, descriptors and values stay far under it', () => {
  // Level k is { a, b }, both the level below, so a copy meets level 0 2 ** k times but reads each level once.
  const levels = 18;
  /** @type {Record<string, unknown>} */ let tree = {};
  for (let i = 0; i < levels; i++) tree = { a: tree, b: tree };
  // Fresh: each level's visit, two keys and two descriptors, and the finding's and the list's own reads.
  const fresh = (levels + 1) * 5 + 20, visits = 2 ** (levels + 1) - 1;
  // Each memo hit charges its visit and its two keys; a leaf has no keys.
  const hits = (visits - (levels + 1)) * 3 - (2 ** levels - 1) * 2;
  assert.ok(fresh * 1000 < STEPS && fresh + hits > STEPS);
  assert.deepEqual(emailParity([issue({ a: tree })]), ['report-data']);
  /** @type {Record<string, unknown>} */ let small = {};
  for (let i = 0; i < 8; i++) small = { a: small, b: small };
  assert.deepEqual(emailParity([issue({ a: small })]), ['x']);
});

test('primitives and listed keys are charged too', () => {
  const zeros = Array(Math.ceil(STEPS / 2) + 1).fill(0);
  assert.deepEqual(emailParity([issue({ zeros })]), ['report-data']);
});

test('one call\'s budget never ends another, a call made inside a trap included', () => {
  /** @type {string[][]} */ const inner = [];
  const zeros = Array(STEPS + 1).fill(0);
  const host = new Proxy(issue(), { getPrototypeOf(target) {
    inner.push(emailParity([{ code: 'y', message: 'n', zeros }]));
    return Reflect.getPrototypeOf(target);
  } });
  assert.deepEqual(emailParity([host]), ['x']);
  assert.deepEqual(inner, [['report-data']]);
});

test('an empty record or list, or a string, may sit at DEPTH; one more step is refused', () => {
  const at = DEPTH - 2;
  for (const leaf of [{}, [], 'leaf', 0, null]) assert.deepEqual(emailParity([issue({ a: wrap(leaf, at) })]), ['x']);
  assert.deepEqual(emailParity([issue({ a: wrap({ k: 1 }, at) })]), ['report-data']);
  assert.deepEqual(emailParity([issue({ a: wrap([1], at) })]), ['report-data']);
  assert.deepEqual(emailParity([issue({ a: wrap('leaf', at + 1) })]), ['report-data']);
});

test('a reused value is held to DEPTH wherever it is met, in either order', () => {
  const at = DEPTH - 2, empty = {}, full = { k: 1 };
  assert.deepEqual(emailParity([issue({ a: empty, b: wrap(empty, at) })]), ['x']);
  assert.deepEqual(emailParity([issue({ a: wrap(empty, at), b: empty })]), ['x']);
  assert.deepEqual(emailParity([issue({ a: full, b: wrap(full, at) })]), ['report-data']);
  assert.deepEqual(emailParity([issue({ a: wrap(full, at), b: full })]), ['report-data']);
  const chain = wrap({ end: 1 }, DEPTH - 3);
  assert.deepEqual(emailParity([issue({ a: chain })]), ['x']);
  assert.deepEqual(emailParity([issue({ a: chain, b: { c: { d: chain } } })]), ['report-data']);
  assert.deepEqual(emailParity([issue({ b: { c: { d: chain } }, a: chain })]), ['report-data']);
});
