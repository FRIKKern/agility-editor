import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './publish-checklist-read.js';
import { buildPublishChecklist, evaluatePublishGate } from './publish-checklist.js';

// Every visit, own key and memo hit is charged to the call's own budget, and a shared subtree's depth is checked
// each time it is met, so neither reuse nor traversal order slips past STEPS or DEPTH. Past either, a report is
// a report-data finding.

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

test('memo hits alone drive a call past its budget, while every read and primitive stays well under it', () => {
  const keys = 100, refs = 6000;
  /** @type {Record<string, unknown>} */ const shared = { code: 'x', message: 'm' };
  for (let i = 2; i < keys; i++) shared[`k${i}`] = i;
  // Once: the list, its keys and items, and the shared finding's keys and values. Each memo hit charges its visit,
  // its keys and its values again as it is copied, then its code, message, path and blockId as they are read.
  const once = (refs + 1) + refs + keys + keys + 4, again = (refs - 1) * (1 + keys + keys + 4);
  assert.ok(once * 50 < STEPS && once + again > STEPS);
  assert.deepEqual(emailParity(Array(refs).fill(shared)), ['report-data']);
  assert.deepEqual(emailParity(Array(50).fill(shared)), ['x']);
});

test('primitives and listed keys are charged too', () => {
  const zeros = Array(Math.ceil(STEPS / 2) + 1).fill(0);
  assert.deepEqual(emailParity([{ code: 'x', message: 'm', zeros }]), ['report-data']);
});

test('one call\'s budget never ends another, a call made inside a trap included', () => {
  /** @type {string[][]} */ const inner = [];
  const zeros = Array(STEPS + 1).fill(0);
  const host = new Proxy({ code: 'x', message: 'm' }, { getPrototypeOf(target) {
    inner.push(emailParity([{ code: 'y', message: 'n', zeros }]));
    return Reflect.getPrototypeOf(target);
  } });
  assert.deepEqual(emailParity([host]), ['x']);
  assert.deepEqual(inner, [['report-data']]);
});

test('a shared subtree met deeper the second time is refused, and fits where it sits shallow', () => {
  // The list sits at depth 0 and its finding at 1, so a chain under `a` starts at 2 and one under b.c.d at 4.
  /** @type {Record<string, unknown>} */ let chain = { end: 1 };
  for (let i = 1; i < DEPTH - 2; i++) chain = { n: chain };
  assert.deepEqual(emailParity([{ code: 'x', message: 'm', a: chain }]), ['x']);
  assert.deepEqual(emailParity([{ code: 'x', message: 'm', a: chain, b: { c: { d: chain } } }]), ['report-data']);
  assert.deepEqual(emailParity([{ code: 'x', message: 'm', b: { c: { d: chain } }, a: chain }]), ['report-data']);
});
