import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWebToMail } from '../ops/mail-transform.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import * as switcher from './surface-switcher.js';

// The inputs here are hostile on purpose, so they are typed as anything.
const { planSurfaceSwitch: planSwitch, planPreviewStage: planStage } = /** @type {any} */ (switcher);
const sourceRev = 'rev-7';
const field = 'story.title';
const binding = { field, mode: 'text' };
const web = /** @type {any} */ ({ id: 'story', type: 'section', blocks: [
  { id: 'title', type: 'heading', heading: 'Ferry schedule', level: 1, binding },
  { id: 'intro', type: 'paragraph', text: 'Depart at dawn.' },
  { id: 'links', type: 'cards', items: [{ title: 'Routes' }] },
] });
const schema = /** @type {any} */ ({ type: 'story', fields: [{ name: field, type: 'string', title: 'Title' }] });
const mail = transformWebToMail(web, { schema });
const tui = transformWebToTui(web);
const evil = { id: 'intro', type: 'paragraph', text: 'Injected', binding };
const head = { sourceRev, surface: 'web' };
const journal = { head, checkpoint: { blocks: [evil] },
  entries: [{ kind: 'iteration', id: 'lure', candidate: { blocks: [evil] } }], active: 0 };

/** Each switch leaves some key out, so an inherited value has somewhere to land. */
const switches = [
  () => planSwitch(web, { surface: 'web', selected: ['title'] }, { surface: 'email' }, {
    sourceRev, checkpoint: mail }),
  () => planSwitch(web, { surface: 'web', inspector: {} }, {}, { sourceRev, checkpoint: tui }),
  () => planSwitch(web, { surface: 'tui', inspector: { blockId: 'intro' } }, { stage: 2 }, {
    sourceRev, checkpoint: tui }),
  () => planSwitch({ blocks: web.blocks }, { surface: 'web', scrollProgress: 0.5 }, {}, {
    sourceRev, checkpoint: { blocks: [{ id: 'note' }, ...web.blocks] } }),
  () => planSwitch(web, { surface: 'web' }, {}, { sourceRev, checkpoint: { chunks: [{}] } }),
  () => planStage('web', 1, { sourceRev }),
  () => planStage('web', 2, { sourceRev, checkpoint: web }),
  () => planStage('web', 2, { checkpoint: web, taste: journal }),
  ...[{}, { head }, { head, entries: journal.entries }].map((taste) => () => planStage('web', 2, {
    sourceRev, checkpoint: web, taste })),
];

const outcome = (/** @type {() => any} */ plan) => {
  try {
    return { plan: plan() };
  } catch (error) {
    return { error: `${error?.name}: ${error?.message}` };
  }
};

/** @param {object} proto @param {string | number} key @param {unknown} value @param {() => unknown} plan */
function lured(proto, key, value, plan) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try {
    return outcome(plan);
  } finally {
    delete proto[key];
  }
}

const lures = {
  surface: 'tui', stage: 2, selected: ['intro'], inspector: { blockId: 'intro' }, scrollProgress: 0.9,
  blockId: 'intro', field, binding, intent: { boundFieldRefs: [field] }, boundFieldRefs: [field],
  sections: [{ blocks: [evil] }], blocks: [evil], nodes: [{ block: evil }], kind: 'section', type: 'section',
  taste: journal, checkpoint: { blocks: [evil] }, sourceRev, head, entries: journal.entries, active: 0,
};

test('an inherited surface never picks the view', () => {
  const plan = () => planSwitch(web, { surface: 'web' }, {}, { sourceRev, checkpoint: web });
  assert.equal(lured(Object.prototype, 'surface', 'tui', plan).plan?.state.surface, 'web');
  const blank = () => planSwitch(web, {}, { surface: 'web' }, { sourceRev, checkpoint: web });
  assert.match(lured(Object.prototype, 'surface', 'tui', blank).error ?? '', /RangeError: Unknown Tier-1 surface/);
});

test('no key on Object.prototype changes a switch or its preview', () => {
  for (const plan of switches) {
    const clean = outcome(plan);
    for (const [key, value] of Object.entries(lures)) {
      assert.deepEqual(lured(Object.prototype, key, value, plan), clean, key);
    }
  }
});

test('an index on Array.prototype never fills a hole or an empty selection', () => {
  const sparse = { blocks: [web.blocks[0], , web.blocks[2]] };
  const current = { surface: 'web', inspector: {}, selected: [], scrollProgress: 0.5 };
  for (const plan of [...switches, () => planSwitch(web, current, {}, { sourceRev, checkpoint: sparse })]) {
    const clean = outcome(plan);
    assert.deepEqual(lured(Array.prototype, 0, 'intro', plan), clean);
    assert.deepEqual(lured(Array.prototype, 1, evil, plan), clean);
  }
});

test('a proxy is read as its own data: no getter or get trap runs, and a revoked one holds nothing', () => {
  let runs = 0;
  /** @param {any} value @returns {any} */
  const trap = (value) => new Proxy(value, { get() { runs += 1; throw new Error('trap'); } });
  const inputs = { sourceRev, checkpoint: mail };
  const clean = planSwitch(web, { surface: 'web', selected: ['title'] }, { surface: 'email' }, inputs);
  const hostile = planSwitch(trap(web), trap({ surface: 'web', selected: trap(['title']) }),
    trap({ surface: 'email' }), trap({ sourceRev, checkpoint: trap(mail) }));
  assert.equal(runs, 0);
  assert.deepEqual({ ...hostile, doc: web, preview: { ...hostile.preview, ir: mail } }, clean);

  const getter = { get surface() { runs += 1; return 'tui'; } };
  assert.equal(planSwitch(web, { surface: 'web' }, getter, inputs).state.surface, 'web');
  assert.equal(runs, 0);
  const { proxy, revoke } = Proxy.revocable({ surface: 'web' }, {});
  revoke();
  assert.throws(() => planSwitch(web, proxy, {}, inputs), /^RangeError: Unknown Tier-1 surface$/);
  assert.equal(planSwitch(web, { surface: 'web' }, proxy, inputs).state.surface, 'web');
  assert.equal(planStage('web', 1, proxy).ir, undefined);
});

test('a spoofed length is never walked, and a journal index never coerces', () => {
  let reads = 0;
  /** @param {any[]} list @returns {any[]} */
  const spoof = (list) => new Proxy(list, {
    get: (target, key) => (reads += 1, key === 'length' ? 1e6 : Reflect.get(target, key)),
    has: (target, key) => (reads += 1, Reflect.has(target, key)),
  });
  const plan = planSwitch(web, { surface: 'web', selected: spoof(['intro']) }, { surface: 'tui' }, {
    sourceRev, checkpoint: { blocks: spoof([...web.blocks]) } });
  assert.equal(reads, 0);
  assert.deepEqual(plan.selection, ['intro']);
  assert.deepEqual(plan.scrollAnchor, { blockId: 'title', index: 0, offset: 0 });

  const active = { [Symbol.toPrimitive]() { throw new Error('coerced'); } };
  const taste = { ...journal, active };
  assert.deepEqual(planStage('web', 2, { sourceRev, checkpoint: web, taste }),
    { stage: 1, ir: web, reason: 'rejected-taste' });
});

test('an index on Array.prototype never names the inspected field', () => {
  const plan = () => planSwitch(web, { surface: 'web', inspector: { blockId: 'intro' } }, {}, {
    sourceRev, checkpoint: web });
  const focus = { blockId: 'intro', field: null, readOnly: false };
  assert.deepEqual(outcome(plan).plan.inspectorFocus, focus);
  assert.deepEqual(lured(Array.prototype, 0, field, plan).plan?.inspectorFocus, focus);
});

test('a journal index is an own index below the entries list length', () => {
  const lure = { kind: 'iteration', id: 'lure', candidate: { blocks: [evil] } };
  const own = { value: lure, enumerable: true, configurable: true, writable: true };
  const past = new Proxy([], { ownKeys: () => ['length', '3'],
    getOwnPropertyDescriptor: (target, key) => key === '3' ? own : Reflect.getOwnPropertyDescriptor(target, key) });
  for (const [entries, active] of [[Object.assign([], { '-1': lure }), -1], [Object.assign([], { '1.5': lure }), 1.5],
    [past, 3]]) {
    assert.deepEqual(planStage('web', 2, { sourceRev, checkpoint: web, taste: { head, entries, active } }),
      { stage: 1, ir: web, reason: 'missing-taste' }, String(active));
  }
});
