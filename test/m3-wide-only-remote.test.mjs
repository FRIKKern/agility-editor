// M3 derived frames on a host that takes ops (contract 0.1 with an acceptor, and 0.2). A wide-only section's compact
// frame is stored by its first edit; locally, Undo takes it out again (pin-frame implied: true), but that field is
// host-local. A host keeps a frame that pin-frame with pin: null unpins (docs/SEAMS.md seam 2 rule 2), so with a host
// the editor records that inverse instead: its Undo keeps { cols: 8 }, which draws the same M0 frame the section
// implied. Here a host written from the seam text, apart from src/ops/place.js, takes every op the element sends, and
// after each edit, Undo and Redo it holds the section the editor holds. Pure Node: the element in the stub DOM.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { resolvePlaces } from '../src/canvas/grid.js';
import { checkRemoteOp, fromCoreOp, toCoreOp } from '../src/element/core-ops.js';
import { mount } from '../src/element/embed-harness.mjs';
import { initCompactFrame } from '../src/geometry/compact-policy.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';

/** @typedef {import('../src/model/types.js').Section} Section */

/** The starting page, storing only its wide frame. */
function wideOnly() {
  const section = createM1Page();
  delete section.layout.frames.compact;
  return section;
}

const M0 = initCompactFrame(wideOnly()).section.layout.frames.compact.places;

/**
 * Seam 2 as written: place writes one place and pins a derived frame with the boxes it carries (a compact frame the
 * section does not store starts as the M0 default, 8 columns); pin-frame sets or clears the pin, writes the places it
 * carries, and with pin: null and none takes them out. No verb takes a frame out.
 * @param {Section} section @param {any} op
 */
function hostApply(section, op) {
  assert.equal(Object.hasOwn(op, 'implied'), false, 'no host-local field reaches the host');
  const next = structuredClone(section);
  const { frames } = next.layout;
  if (!Object.hasOwn(frames, op.frame)) frames[op.frame] = { cols: 8 };
  const frame = frames[op.frame];
  if (op.op === 'place') {
    frame.places ??= structuredClone(op.derived);
    const { area: _, ...kept } = frame.places[op.id] ?? {};
    for (const key of /** @type {const} */ (['z', 'focal'])) {
      if (op[key] === null) delete kept[key];
      else if (op[key] !== undefined) kept[key] = op[key];
    }
    frame.places[op.id] = { area: op.area, ...kept };
  } else if (op.op === 'pin-frame') {
    delete frame.pin;
    if (op.pin) frame.pin = op.pin;
    if (op.places) frame.places = structuredClone(op.places);
    else if (op.pin === null) delete frame.places;
  } else assert.fail(`the host was sent ${op.op}`);
  return next;
}

for (const contract of ['0.1', '0.2']) {
  test(`contract ${contract}: a host holds the editor's section through compact edits, Undo and Redo`, async () => {
    const { el } = mount({ contract, frame: 'compact' }, wideOnly());
    let host = wideOnly();
    /** @type {any[][]} */ const sent = [];
    el.accept = async (/** @type {any[]} */ ops) => {
      sent.push(ops);
      host = ops.map((op) => fromCoreOp(op, host)).reduce(hostApply, host);
      return contract === '0.2' ? { rev: String(sent.length), field_revs: {} } : String(sent.length);
    };
    const step = async (/** @type {boolean} */ done, /** @type {string} */ what) => {
      assert.ok(done, what);
      await setImmediate();
      assert.deepEqual(validateSection(el.section), [], what);
      assert.deepEqual(host, el.section, `${what}: the host holds the editor's section`);
      assert.deepEqual(el.section.layout.frames.wide, wideOnly().layout.frames.wide, `${what}: wide is untouched`);
    };
    const derived = resolvePlaces(el.section, 'compact');
    assert.deepEqual(derived, M0);

    await step(el.apply({ op: 'place', frame: 'compact', id: 'p1', area: [5, 1, 8, 9], derived }), 'move');
    assert.deepEqual(el.section.layout.frames.compact, { cols: 8, places: { ...M0, p1: { area: [5, 1, 8, 9] } } });
    await step(el.undo(), 'Undo');
    assert.deepEqual(el.section.layout.frames.compact, { cols: 8 }, 'Undo keeps the frame the host keeps');
    assert.deepEqual(resolvePlaces(el.section, 'compact'), M0, 'and it draws the M0 frame the section implied');
    await step(el.redo(), 'Redo');
    assert.deepEqual(el.section.layout.frames.compact.places.p1, { area: [5, 1, 8, 9] });

    const pin = { by: 'owner', reason: 'Pin frame' };
    await step(el.apply({ op: 'pin-frame', frame: 'compact', pin, places: resolvePlaces(el.section, 'compact') }),
      'Pin frame');
    await step(el.apply({ op: 'place', frame: 'compact', id: 'img', area: [7, 1, 11, 9], focal: [0.2, 0.8] }),
      'focal point');
    assert.deepEqual(el.section.layout.frames.wide.places.img.focal, [0.5, 0.4]);
    await step(el.apply({ op: 'pin-frame', frame: 'compact', pin: null }), 'Reset');
    for (let k = 0; k < 4; k++) await step(el.undo(), `Undo ${k + 1}`);
    assert.deepEqual(el.section.layout.frames.compact, { cols: 8 });
    assert.deepEqual(resolvePlaces(el.section, 'compact'), M0);
    assert.ok(sent.flat().every((op) => !Object.hasOwn(op, 'implied')));
  });
}

test('a local Undo that takes the stored frame out is refused once a host takes ops, and kept for later', () => {
  const { el, details } = mount({ frame: 'compact' }, wideOnly());
  const derived = resolvePlaces(el.section, 'compact');
  assert.ok(el.apply({ op: 'place', frame: 'compact', id: 'p1', area: [5, 1, 8, 9], derived }));
  const edited = el.section;
  for (const contract of ['0.1', '0.2']) {
    el.contract = contract;
    /** @type {any[]} */ const calls = [];
    el.accept = (/** @type {any} */ ops) => calls.push(ops);
    assert.equal(el.undo(), false, contract);
    assert.deepEqual(calls, [], `${contract}: nothing is sent`);
    assert.equal(details('error').at(-1).code, 'unsupported-op');
    assert.deepEqual(el.section, edited);
  }
  el.contract = '0.1';
  el.accept = null;
  assert.ok(el.undo());
  assert.deepEqual(el.section, wideOnly(), 'with no host, Undo leaves the section wide-only');
});

test('pin-frame implied is host-local: it never crosses the wire either way', () => {
  const op = { op: 'pin-frame', section: 's1', frame: 'compact', pin: null, places: null, implied: true };
  for (const check of [checkRemoteOp, toCoreOp, fromCoreOp]) {
    assert.throws(() => check(op), { code: 'unsupported-op' }, check.name);
  }
  const { implied: _, ...plain } = op;
  assert.deepEqual(toCoreOp(plain), plain);
});
