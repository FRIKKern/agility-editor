// gateProposal and sectionFindings read their caller's proposal, section and options once per call as own data: each
// object's prototype, own keys and descriptors once however often it appears, a step budget and a depth cap that end
// as one data finding, options no prototype or getter supplies, and checks on built-ins taken at load. Synthetic
// proposals and sections only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENT, propose } from '../../test/agent-briefs.mjs';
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

test('one object in both the proposal and the section is read once for the call', () => {
  const area = counted([1, 2, 4, 12]);
  const section = createM1Page();
  const places = /** @type {Record<string, { area: unknown }>} */ (section.layout.frames.wide.places);
  places.h1 = { area: area.proxy };
  const gate = gateProposal(section, propose(place(area.proxy)));
  assert.equal(gate.ok, true, JSON.stringify(gate));
  onceEach(area.counts);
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

test('a label or a revision only Object.prototype holds is no part of the proposal', () => {
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype);
  try {
    proto.label = 7;
    proto.ifRev = 'planted';
    const gate = gateProposal(createM1Page(), propose(patch({ text: 'Words.' })));
    assert.equal(gate.ok, true, JSON.stringify(gate));
    if (!gate.ok) return;
    assert.equal(gate.review.ifRev, null);
    assert.equal(Object.hasOwn(gate.review.ops[0], 'ifRev'), false);
    assert.equal(gate.review.label, 'Agent proposal');
  } finally {
    delete proto.label;
    delete proto.ifRev;
  }
  const own = gateProposal(createM1Page(), { actor: AGENT, docId: 'drafts.home', ops: [patch({ text: 'Words.' })] });
  assert.equal(own.ok && own.review.label, 'Agent proposal');
});

test('an object met again is charged its keys again, so a shared record past the step budget is one finding', () => {
  // 1,000 keys listed once and 600 places that hold the record: about 600,000 visits and 2,600 keys read. Only a
  // memo hit's charge for its keys, about 600,000 more, takes the call past 1,000,000.
  /** @type {Record<string, number>} */ const record = {};
  for (let i = 0; i < 1000; i++) record[`k${i}`] = i;
  const places = Array.from({ length: 600 }, () => record);
  const found = findings(gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })), extra: places }));
  assert.equal(found.length, 1);
  assert.equal(found[0].code, 'data');
  assert.equal(found[0].path, 'proposal');
  assert.match(found[0].message, /over \d+ reads/);
  // Half as many places stay inside the budget, and the budget is the call's own: the next call starts afresh.
  const inside = findings(gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })),
    extra: places.slice(0, 300) }));
  assert.deepEqual(inside.map(({ code }) => code), ['proposal-field']);
  assert.equal(gateProposal(createM1Page(), propose(patch({ text: 'Words.' }))).ok, true);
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

test('a record is copied with no prototype, so the copy inherits nothing', () => {
  const gate = gateProposal(createM1Page(), propose(patch({ text: 'Words.' })));
  assert.equal(gate.ok, true, JSON.stringify(gate));
  const section = createM1Page();
  const seen = [];
  const step = (/** @type {import('../model/types.js').Section} */ next) => {
    seen.push(Object.getPrototypeOf(next), Object.getPrototypeOf(next.blocks[0]));
    return { section: next };
  };
  gateProposal(section, propose(patch({ text: 'Words.' })), { step });
  assert.deepEqual(seen, [null, null]);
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

test('a list whose length is past an array length is refused before an item is described', () => {
  const list = counted(['a']);
  const lying = new Proxy(list.proxy, { getOwnPropertyDescriptor: (t, key) => key === 'length'
    ? { value: 2 ** 32, writable: true, enumerable: false, configurable: false }
    : Reflect.getOwnPropertyDescriptor(t, key) });
  const found = findings(gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })), extra: lying }));
  assert.equal(found[0].code, 'data');
  assert.equal(list.counts.has('describe:0'), false);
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

test('Array, String, Map and WeakSet members the gate once called, replaced after load, decide no answer', () => {
  /** @type {[object, string, unknown][]} */ const fakes = [[Array.prototype, 'includes', () => false],
    [Array.prototype, 'some', () => true], [Array.prototype, 'entries', function* entries() {}],
    [Array.prototype, 'findIndex', () => -1], [Array.prototype, 'forEach', () => {}],
    [String.prototype, 'startsWith', () => false], [Map.prototype, 'has', () => false],
    [Map.prototype, 'get', () => undefined], [WeakSet.prototype, 'has', () => false]];
  const run = () => [gateProposal(createM1Page(), propose(patch({ text: 'Words.' })), { docId: 'home' }),
    gateProposal(createM1Page(), { ...propose(patch({ text: 'Words.' })), actor: '  ' }),
    gateProposal(createM1Page(), propose({ op: 'insert-after', afterId: 'p1',
      block: { id: 'p2', type: 'paragraph', text: '   ' } }))];
  const before = run();
  const saved = fakes.map(([target, key]) => Reflect.get(target, key));
  let after;
  try {
    for (const [target, key, fake] of fakes) Reflect.set(target, key, fake);
    after = run();
  } finally {
    for (let i = 0; i < fakes.length; i++) Reflect.set(fakes[i][0], fakes[i][1], saved[i]);
  }
  for (let i = 0; i < fakes.length; i++) assert.equal(Reflect.get(fakes[i][0], fakes[i][1]), saved[i], fakes[i][1]);
  assert.deepEqual(after, before);
  assert.equal(before[0].ok, true, JSON.stringify(before[0]));
  assert.equal(findings(before[1])[0].code, 'actor');
  assert.equal(before[2].ok, false);
});
