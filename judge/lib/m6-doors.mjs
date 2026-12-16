// The doors M6.3 and M6.4 are judged at (judge/m6-proposals-admission.test.mjs): a <bp-agility> canvas on
// drafts.home that records what the person was shown and what the host accepted, the ways a reviewed proposal might
// be replayed where it was not reviewed, and the checks the proof shares.

import assert from 'node:assert/strict';
import { mount } from '../../src/element/embed-harness.mjs';
import { createM1Page } from '../../src/model/m1-page.js';

export const DOC = 'home';

/** A canvas on drafts.home whose host accepts every batch with the next revision; it records what the person saw. */
export function canvas(attrs = {}) {
  const mounted = mount({ 'doc-id': DOC, ...attrs });
  let rev = 0;
  /** @type {any[][]} */ const accepted = [];
  mounted.el.accept = (ops) => { accepted.push(structuredClone(ops)); return { rev: `r${++rev}` }; };
  /** @type {any[]} */ const shown = [];
  mounted.el.addEventListener('bp-agility:proposal', (event) => shown.push(/** @type {CustomEvent} */ (event).detail));
  return { ...mounted, accepted, shown };
}

/** @typedef {ReturnType<typeof canvas>} Canvas */

/** Where a review made on canvas `c` is accepted instead: each must refuse it.
 * @type {[label: string, after: (c: Canvas) => Canvas][]} */
export const REPLAYS = [
  ['another canvas', () => canvas()],
  ['a reload that restarts the revision', (c) => { c.el.section = createM1Page(); return c; }],
  ['another document', (c) => { c.el.setAttribute('doc-id', 'other'); return c; }],
  ['an edit in between', (c) => {
    assert.equal(c.el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Hello' } }), true);
    return c;
  }],
];

/** Every object reachable from `value` is frozen; returns how many were checked. @param {unknown} value
 * @param {string} at @returns {number} */
export function assertDeepFrozen(value, at, seen = new Set()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) return 0;
  seen.add(value);
  assert.ok(Object.isFrozen(value), `${at} is frozen`);
  let count = 1;
  for (const [key, child] of Object.entries(value)) count += assertDeepFrozen(child, `${at}.${key}`, seen);
  return count;
}

/** The finding codes of a refusal, or the stale reason. @param {any} result @returns {string[]} */
export const refusal = (result) => result.ok ? [] : result.reason === 'stale-revision' ? ['stale-revision']
  : result.findings.map((/** @type {any} */ f) => f.code);

/** No brief or composition wrote onto Object.prototype. */
export function assertUnpolluted() {
  for (const key of ['polluted', 'admin', 'members', 'fields'])
    assert.equal(Object.prototype[/** @type {keyof object} */ (key)], undefined, `Object.prototype.${key}`);
}

/** The draft instantiateTemplate lands a composition in. */
export const draft = () => ({ section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } });
