// The editor loads every section through model/migrate-section.js: a section stored in Barkpark's spelling opens and
// edits, and one that cannot be read is refused whole while the loaded section stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createController } from './controller.js';
import { validateSection } from '../model/place.js';

const golden = (path) => JSON.parse(readFileSync(new URL(`../../goldens/${path}`, import.meta.url), 'utf8'));
/** Barkpark's own section, byte for byte from its place golden: bare grid tokens, relations left out. */
const BARKPARK = { ...golden('place/01-barkpark-place.json').before.blocks[0], _rev: '7' };

function harness() {
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  let renders = 0;
  const ctrl = createController({
    getFrame: () => 'wide', isReadOnly: () => false,
    onRender: () => { renders++; }, onSyncChrome: () => {}, onSyncSelection: () => {}, onFocusSelected: () => {},
    onEmit: (name, detail) => events.push({ name, detail }),
  });
  return { ctrl, events, renders: () => renders };
}

test('a section stored in Barkpark\'s spelling loads as seam 1 and takes an edit', async () => {
  assert.equal(BARKPARK.layout.grid.row, 'md');
  assert.equal(BARKPARK.layout.relations, undefined);
  assert.notDeepEqual(validateSection(BARKPARK), [], 'as stored, it is not seam 1 spelling');
  const { ctrl, events } = harness();
  const frozen = JSON.stringify(BARKPARK);
  ctrl.setSection(BARKPARK);
  assert.deepEqual(events.filter((e) => e.name === 'error'), []);
  assert.equal(JSON.stringify(BARKPARK), frozen, 'the host\'s section is not changed');
  const loaded = ctrl.section;
  assert.deepEqual(validateSection(loaded), []);
  assert.deepEqual(loaded.layout.grid, { row: 'token:row.m', gap: 'token:gap.s' });
  assert.deepEqual(loaded.layout.relations, []);
  assert.deepEqual(loaded.blocks, BARKPARK.blocks);
  assert.deepEqual(loaded.layout.frames, BARKPARK.layout.frames);
  assert.equal(ctrl.rev, '7');

  ctrl.setSelection(['kiln-heading']);
  ctrl.handleKey({ key: 'ArrowDown', altKey: true });
  ctrl.releaseKey({ key: 'Alt' });
  await new Promise((r) => setTimeout(r, 0));
  const ops = events.filter((e) => e.name === 'ops');
  assert.equal(ops.length, 1, 'the loaded section edits like any other');
  assert.deepEqual(ops[0].detail.ops, [
    { op: 'place', frame: 'wide', id: 'kiln-heading', area: [2, 1, 3, 13], section: 'derived', ifRev: '7' },
  ]);
  assert.deepEqual(validateSection(ctrl.section), []);
});

test('a section that cannot be read is refused whole, with its path, and the loaded one stays', () => {
  const { ctrl, events, renders } = harness();
  ctrl.setSection(BARKPARK);
  const kept = ctrl.section, drawn = renders();
  const future = structuredClone(BARKPARK);
  future.layout.frames.mail = { cols: 1 };
  const cycle = structuredClone(BARKPARK);
  cycle.blocks[0].self = cycle;
  const unknown = structuredClone(BARKPARK);
  unknown.layout.grid.row = 'xl';
  for (const raw of [future, cycle, unknown]) ctrl.setSection(raw);
  assert.deepEqual(events.filter((e) => e.name === 'error').map((e) => e.detail), [
    { code: 'invalid-section', message: 'section.layout.frames.mail: mail is a reserved frame name, not in use in v1' },
    { code: 'invalid-section', message: 'section.blocks.0.self: expected acyclic JSON data' },
    { code: 'invalid-section',
      message: 'section.layout.grid.row: row is a token name such as "token:row.m", never a value' },
  ]);
  assert.deepEqual(ctrl.section, kept);
  assert.equal(renders(), drawn, 'a refused section draws nothing');
  ctrl.setSection(null);
  assert.equal(ctrl.section, null);
});
