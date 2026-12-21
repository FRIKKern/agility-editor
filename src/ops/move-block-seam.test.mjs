import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyMoveBlock } from './move-block.js';
import { OpRefused } from './place.js';

/** A section with every part seam 1 reads: two frames, places with z and focal, and both relations. */
const base = () => ({
  type: 'section', id: 's1', variant: 'wide',
  blocks: [{ id: 'a', type: 'heading' }, { id: 'b', type: 'figure' }, { id: 'c', type: 'divider' }],
  layout: {
    mode: 'place', grid: { row: 'token:row0.m', gap: 'token:gap-x.m-2.s' },
    frames: {
      wide: { cols: 12, ref: true, pin: { by: 'host', reason: 'kept' }, places: { a: { area: [1, 1, 2, 3] } } },
      compact: { cols: 8, places: { b: { area: [2, 2, 3, 4], z: 1, focal: [0.3, 0.4] } } },
    },
    relations: [{ rel: 'lead', block: 'a' }, { rel: 'align', blocks: ['a', 'b'], edge: 'left' }],
  },
});
/** @typedef {ReturnType<typeof base>} Draft */
/** @typedef {Record<string, unknown>} Loose */

/** Each case changes a fresh section; seam 1 must find in it what validateSection finds, word for word.
 * @type {[string, (s: Draft) => void][]} */
const CASES = [
  ['valid', () => {}],
  ['type', (s) => { s.type = 'page'; }],
  ['variant', (s) => { s.variant = 'odd'; }],
  ['no layout', (s) => { delete s.layout; }],
  ['layout list', (s) => { /** @type {Loose} */ (s).layout = []; }],
  ['mode', (s) => { s.layout.mode = 'flow'; }],
  ['no grid', (s) => { delete s.layout.grid; }],
  ['grid values', (s) => { s.layout.grid = { row: '4px', gap: 'token:gap' }; }],
  ['grid tokens', (s) => { s.layout.grid = { row: 'token:Row.m', gap: 'token:gap.m.' }; }],
  ['grid digit', (s) => { s.layout.grid = { row: 'token:1a.b', gap: 'token:a..b' }; }],
  ['grid line end', (s) => { s.layout.grid = { row: 'token:a.b\n', gap: ' token:a.b' }; }],
  ['frames list', (s) => { /** @type {Loose} */ (s.layout).frames = []; }],
  ['two refs', (s) => { /** @type {Loose} */ (s.layout.frames.compact).ref = true; }],
  ['no ref, bad ref', (s) => { /** @type {Loose} */ (s.layout.frames.wide).ref = 'yes'; }],
  ['names', (s) => { /** @type {Loose} */ (s.layout.frames).page = { cols: 4 }; /** @type {Loose} */ (
    s.layout.frames).odd = 3; }],
  ['cols', (s) => { s.layout.frames.wide.cols = 0; }],
  ['pin', (s) => { /** @type {Loose} */ (s.layout.frames.wide).pin = { by: 'host' }; }],
  ['places list', (s) => { /** @type {Loose} */ (s.layout.frames.wide).places = []; }],
  ['orphan and place', (s) => { /** @type {Loose} */ (s.layout.frames.wide.places).zz = 7; }],
  ['area short', (s) => { s.layout.frames.wide.places.a.area = [1, 2, 3]; }],
  ['area long', (s) => { s.layout.frames.wide.places.a.area = [1, 1, 2, 3, 4]; }],
  ['area order', (s) => { s.layout.frames.wide.places.a.area = [2, 3, 2, 3]; }],
  ['area width', (s) => { s.layout.frames.wide.places.a.area = [1, 1, 2, 14]; }],
  ['area halves', (s) => { s.layout.frames.wide.places.a.area = [1, 1.5, 2, 3]; }],
  ['z and focal', (s) => { const b = s.layout.frames.compact.places.b; b.z = 1.5; b.focal = [2, 0]; }],
  ['focal long', (s) => { s.layout.frames.compact.places.b.focal = [0.1, 0.2, 0.3]; }],
  ['focal list', (s) => { /** @type {Loose} */ (s.layout.frames.compact.places.b).focal = { 0: 0.1, 1: 0.2 }; }],
  ['relations record', (s) => { /** @type {Loose} */ (s.layout).relations = {}; }],
  ['relation kinds', (s) => { /** @type {Loose} */ (s.layout).relations = [null, { rel: 'lead', block: 3 },
    { rel: 'lead', block: 'zz' }, { rel: 'align', blocks: ['a'] }, { rel: 'align', blocks: ['a', 7, 'zz'],
      edge: 'top' }, { rel: 'nope' }, { rel: { a: 1 } }, { rel: 1n }]; }],
  ['holey relations', (s) => { const list = [s.layout.relations[0]]; list[2] = s.layout.relations[1];
    /** @type {Loose} */ (s.layout).relations = list; }],
  ['cycle', (s) => { /** @type {Loose} */ (s.layout.frames.wide).loop = s.layout.frames; }],
  ['proto key', (s) => { s.layout.frames.wide.places = JSON.parse('{"__proto__": {"area": [1, 1, 2, 2]}}'); }],
  ['trap', (s) => { s.layout.frames = new Proxy(s.layout.frames, { ownKeys: () => { throw new Error('trap'); } }); }],
];

test('seam 1 on the moved copy finds what validateSection finds, in the same order and words', () => {
  for (const [name, change] of CASES) {
    const section = base();
    change(section);
    const expected = validateSection(section);
    let caught;
    try {
      applyMoveBlock(section, { op: 'move-block', id: 'a', to: 1 });
    } catch (error) {
      caught = error;
    }
    if (expected.length === 0) {
      equal(caught, undefined, name);
      continue;
    }
    ok(caught instanceof OpRefused, name);
    equal(caught.code, 'invalid', name);
    deepEqual(caught.findings, expected, name);
    equal(caught.message, `invalid section: ${expected[0].message}`, name);
  }
});
