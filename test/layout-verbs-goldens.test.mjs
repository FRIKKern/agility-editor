// 01–04 are goldens/ops/{relate,unrelate,pin-frame,turn-into}.json, byte for byte, from
// FRIKKern/portable-doc@05189a266797d7354e7a96cdd8fb9bdbeae2a96c. 05–12 are synthetic Agility pages.
// Like place-goldens, these exercise the section ops on the wire values before checking local token spelling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { readingOrder, validateSection } from '../src/model/place.js';
import { applyOp, OpRefused } from '../src/ops/place.js';
import { applyTurnInto } from '../src/ops/turn-into.js';

const DIR = new URL('../goldens/layout-verbs/', import.meta.url);
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const GOLDENS = FILES.map((name) => ({
  name, barkpark: name.includes('-barkpark-'), ...JSON.parse(readFileSync(new URL(name, DIR), 'utf8')),
}));
const WIRE = {
  relate: ['section', 'relation', 'at'],
  unrelate: ['section', 'index'],
  'pin-frame': ['section', 'frame', 'pin', 'places'],
  'turn-into': ['section', 'id', 'type', 'map', 'drops'],
};

test('twelve layout goldens: one Barkpark page, one synthetic round trip and one refusal per verb', () => {
  assert.ok(FILES.length > 0, 'goldens/layout-verbs/ holds no goldens');
  assert.equal(FILES.length, 12);
  for (const verb of Object.keys(WIRE)) {
    const cases = GOLDENS.filter((g) => g.op.op === verb);
    assert.equal(cases.filter((g) => g.barkpark && g.after && g.name.endsWith(`-barkpark-${verb}.json`)).length, 1);
    assert.equal(cases.filter((g) => !g.barkpark && g.after && g.inverse).length, 1);
    assert.equal(cases.filter((g) => !g.barkpark && g.refused).length, 1);
    for (const { name, op, after, refused } of cases) {
      assert.notEqual(Boolean(after), Boolean(refused), name);
      assert.equal(typeof op.ifRev, 'string', name);
      if (verb !== 'turn-into') assert.equal(typeof op.section, 'string', name);
      const keys = new Set(['op', 'ifRev', ...WIRE[verb]]);
      for (const key of Object.keys(op)) assert.ok(keys.has(key), `${name}: unexpected ${key}`);
    }
  }
});

// Barkpark's turn-into identifies a child without a section. Do not add a section to its wire op.
function sectionIn(page, op) {
  const found = page.blocks.filter((b) => b.type === 'section' && (op.section === undefined
    ? b.blocks.some((child) => child.id === op.id) : b.id === op.section));
  assert.equal(found.length, 1, 'exactly one target section');
  return found[0];
}

// All four upstream pages use bare grid tokens. Both findings exist before the op and no others are allowed.
const BARKPARK_GAPS = ['grid-token layout.grid.row', 'grid-token layout.grid.gap'];
function spelled(section) {
  const copy = structuredClone(section);
  const grid = copy.layout.grid;
  grid.row = `token:row.${grid.row}`;
  grid.gap = `token:gap.${grid.gap}`;
  return copy;
}

// The upstream files specify after, without an inverse. Pin the undo payloads separately here.
function barkparkInverse(before, op) {
  const { section, frame, id, ifRev } = op;
  switch (op.op) {
    case 'relate': return { op: 'unrelate', section, index: 1 };
    case 'unrelate': return { op: 'relate', section, at: 0, relation: before.layout.relations[0] };
    case 'pin-frame': {
      const { pin, places } = before.layout.frames[frame];
      return { op: 'pin-frame', section, frame, pin, places };
    }
    case 'turn-into': return { op: 'replace-block', id, ifRev, block: before.blocks.find((b) => b.id === id) };
  }
}

function apply(section, op) {
  const run = op.op === 'turn-into' || op.op === 'replace-block' ? applyTurnInto : applyOp;
  const snapshot = structuredClone({ section, op });
  try {
    return run(section, op);
  } finally {
    assert.deepEqual({ section, op }, snapshot, 'apply, undo and refusal leave both inputs unchanged');
  }
}

for (const { name, barkpark, before, op, after, inverse, refused } of GOLDENS) {
  test(`${name}: ${refused ? 'refused without changes' : 'exact page and inverse round trip'}`, () => {
    const input = sectionIn(before, op);
    const findings = (s) => validateSection(s).map((f) => `${f.code} ${f.path}`);
    assert.deepEqual(findings(input), barkpark ? BARKPARK_GAPS : []);
    if (refused) {
      assert.throws(() => apply(input, op), (error) => {
        assert.ok(error instanceof OpRefused);
        assert.equal(error.code, refused.code);
        assert.deepEqual(error.findings, refused.findings);
        return true;
      });
      return;
    }
    const result = apply(input, op);
    const blocks = before.blocks.map((b) => b === input ? result.section : b);
    assert.deepEqual({ ...before, blocks }, after);
    assert.deepEqual(readingOrder(result.section), readingOrder(input));
    assert.deepEqual(findings(result.section), barkpark ? BARKPARK_GAPS : []);
    assert.deepEqual(result.inverse, barkpark ? barkparkInverse(input, op) : inverse);
    assert.deepEqual(apply(result.section, result.inverse).section, input);
    if (barkpark) {
      const local = spelled(input), expected = spelled(sectionIn(after, op));
      assert.deepEqual(validateSection(local), []);
      assert.deepEqual(validateSection(expected), []);
      assert.deepEqual(apply(local, op).section, expected);
    }
  });
}

test('turn-into refuses an omitted, incomplete or overstated loss ledger', () => {
  const g = GOLDENS.find((g) => g.name === '04-barkpark-turn-into.json');
  const input = sectionIn(g.before, g.op);
  const { drops, ...op } = g.op;
  assert.deepEqual(drops, ['level']);
  for (const candidate of [op, { ...op, drops: [] }, { ...op, drops: ['level', 'text'] }]) {
    assert.throws(() => apply(input, candidate), { name: 'OpRefused', code: 'drops' });
  }
});
