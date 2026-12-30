// gateProposal and sectionFindings read their caller's proposal, section and options once per call as own data: each
// object's prototype, own keys and descriptors once however often it appears, a step budget and a depth cap that end
// as one data finding, options no prototype or getter supplies, and checks on built-ins taken at load. Synthetic
// proposals and sections only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propose } from '../../test/agent-briefs.mjs';
import { createM1Page } from '../model/m1-page.js';
import { gateProposal, sectionFindings } from './agent-proposal.js';
import { DEPTH } from './agent-proposal-read.js';

const patch = (/** @type {unknown} */ set) => ({ op: 'patch-block', id: 'p1', set });
const place = (/** @type {unknown} */ area) => ({ op: 'place', frame: 'wide', id: 'h1', area });

/** A proxy over `target` that counts every trap by name and key. @param {object} target */
function counted(target) {
  /** @type {Map<string, number>} */ const counts = new Map();
  const bump = (/** @type {string} */ name) => counts.set(name, (counts.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => (bump(`describe:${String(key)}`), Reflect.getOwnPropertyDescriptor(t, key)),
    get: (t, key, r) => (bump(`get:${String(key)}`), Reflect.get(t, key, r)),
    has: (t, key) => (bump(`has:${String(key)}`), Reflect.has(t, key)),
  });
  return { proxy, counts };
}

/** @param {Map<string, number>} counts */
function onceEach(counts) {
  for (const [name, count] of counts) assert.equal(count, 1, `${name} read ${count} times`);
  assert.equal([...counts.keys()].some((name) => name.startsWith('get:')), false, 'no get trap runs');
}

/** @param {ReturnType<typeof gateProposal>} gate */
function findings(gate) {
  assert.equal(gate.ok, false, JSON.stringify(gate));
  assert.equal(!gate.ok && gate.reason, 'invalid-proposal');
  return gate.ok || gate.reason !== 'invalid-proposal' ? [] : gate.findings;
}

test('an object met twice in one proposal is read once: one prototype, one key list, one descriptor per key', () => {
  const set = counted({ text: 'Shared words.' });
  const area = counted([1, 2, 3, 14]);
  const gate = gateProposal(createM1Page(), propose(patch(set.proxy), patch(set.proxy), place(area.proxy),
    place(area.proxy)));
  assert.equal(gate.ok, true, JSON.stringify(gate));
  onceEach(set.counts);
  onceEach(area.counts);
  assert.equal(area.counts.get('describe:length'), 1);
  // Each place still gets its own copy, shared with nothing.
  if (!gate.ok) return;
  const [first, second, third, fourth] = gate.review.ops;
  assert.deepEqual(first, second);
  assert.notEqual(Reflect.get(first, 'set'), Reflect.get(second, 'set'));
  assert.notEqual(third.area, fourth.area);
});

test('options are read once each, as own data: no getter runs and no prototype key is an option', () => {
  const options = counted({ rev: '0', docId: 'home' });
  const gate = gateProposal(createM1Page(), propose(patch({ text: 'Words.' })), /** @type {object} */ (options.proxy));
  assert.equal(gate.ok, true, JSON.stringify(gate));
  onceEach(options.counts);
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype);
  try {
    proto.rev = 'planted';
    proto.docId = 'elsewhere';
    proto.step = () => { throw new Error('a planted step ran'); };
    const planted = gateProposal(createM1Page(), propose(patch({ text: 'Words.' })), {});
    assert.equal(planted.ok, true, JSON.stringify(planted));
    assert.equal(planted.ok && planted.review.ifRev, null);
  } finally {
    delete proto.rev;
    delete proto.docId;
    delete proto.step;
  }
});

test('every key of a list is checked before an item is described: a stray key or a hole is refused unasked', () => {
  // Keys '0', 'length' and 'extra': one more than the length, as a dense list has, but index 1 is missing.
  const target = Object.assign(['a', 'b'], { extra: 'c' });
  delete target[1];
  const stray = counted(target);
  const found = findings(gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })), extra: stray.proxy }));
  assert.deepEqual(found.map(({ code, path, message }) => [code, path, message]),
    [['data', 'proposal.extra', 'expected a dense list']]);
  assert.equal([...stray.counts.keys()].some((name) => /^describe:\d/.test(name)), false, 'no item is described');
});

test('sectionFindings keeps a primitive in a field seam 1 ignores, as main read it', () => {
  const section = { ...createM1Page(), extra: undefined, note: Symbol('note') };
  assert.deepEqual(sectionFindings(section, 'section'), []);
  // The gate still takes only JSON data.
  assert.equal(findings(gateProposal({ ...createM1Page(), extra: undefined },
    propose(patch({ text: 'Words.' }))))[0].code, 'data');
});

test('a proposal nested past the depth cap is one data finding at the place it went too deep', () => {
  /** @type {unknown} */ let deep = 'bottom';
  for (let i = 0; i < DEPTH + 40; i++) deep = [deep];
  const found = findings(gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })), extra: deep }));
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'data');
  assert.match(found[0].path, /^proposal\.extra(\.0)+$/);
  assert.match(found[0].message, new RegExp(`nests over ${DEPTH} deep`));
  // Just inside the cap, the copy reads and the envelope rule is what refuses it.
  /** @type {unknown} */ let fits = 'bottom';
  for (let i = 0; i < DEPTH - 2; i++) fits = [fits];
  const inside = findings(gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })), extra: fits }));
  assert.deepEqual(inside.map(({ code, path }) => [code, path]), [['proposal-field', 'proposal.extra']]);
});

test('sectionFindings reads a section as own data: a getter never runs and a shared block is read once', () => {
  let ran = 0;
  const section = createM1Page();
  Object.defineProperty(section, 'blocks', { enumerable: true, get() { ran++; return []; } });
  const found = sectionFindings(section, 'section');
  assert.equal(ran, 0);
  assert.deepEqual(found.map(({ code, path }) => [code, path]), [['data', 'section']]);

  const twice = createM1Page();
  const block = counted({ ...twice.blocks[0] });
  const alias = /** @type {typeof twice.blocks[0]} */ (block.proxy);
  twice.blocks.push(alias, alias);
  const duplicates = sectionFindings(twice, 'section').filter(({ code }) => code === 'block-duplicate');
  assert.ok(duplicates.length >= 1);
  onceEach(block.counts);
});
