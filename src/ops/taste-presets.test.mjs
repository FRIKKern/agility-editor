import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { transformWebToMail, verifyMailIntegrity } from './mail-transform.js';
import { applyTastePreset, resolveTastePreset, TASTE_PRESETS } from './taste-presets.js';
import { transformWebToTui, verifyTuiSurfaceIntegrity } from './tui-transform.js';

const surfaces = ['web', 'email', 'tui'];

function fixture() {
  const section = createM1Page();
  section.blocks[0].heading = '  First edition\n';
  section.blocks[0].binding = { field: 'story.title', mode: 'text', fallback: 'Working title' };
  section.blocks[0].intent = { role: 'heading', boundFieldRefs: ['story.title'], keepTogether: true };
  section.blocks[1].content = [{ type: 'text', text: 'Keep  the spacing.' }];
  /** @type {import('../model/binding.js').DocSchema} */
  const schema = { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story title' }] };
  return { section, schema, doc: { story: { title: 'The latest edition' } } };
}

test('each named preset has a distinct structural recipe for every Tier-1 surface', () => {
  assert.deepEqual(Object.keys(TASTE_PRESETS), ['editorial', 'feature', 'compact']);
  for (const entries of Object.values(TASTE_PRESETS)) assert.deepEqual(Object.keys(entries), surfaces);
  for (const surface of surfaces) {
    const profiles = Object.keys(TASTE_PRESETS).map((name) => {
      const { name: id, surface: target, ...rhythm } = resolveTastePreset(name, surface);
      assert.equal(id, name);
      assert.equal(target, surface);
      assert.deepEqual(rhythm, TASTE_PRESETS[name][surface]);
      return JSON.stringify(rhythm);
    });
    assert.equal(new Set(profiles).size, profiles.length);
  }
});

test('surface recipes resolve to bounded factors, measures and whole-cell density hints', () => {
  for (const name of Object.keys(TASTE_PRESETS)) {
    const [web, email, tui] = surfaces.map((surface) => resolveTastePreset(name, surface));
    for (const { spacingCadence, focalProportion, sheetBalance } of [web, email, tui]) {
      const { withinGroup, betweenGroups } = spacingCadence;
      assert.ok(Number.isFinite(withinGroup) && withinGroup > 0 && withinGroup <= betweenGroups);
      assert.ok(Number.isFinite(betweenGroups));
      assert.ok(focalProportion > 0 && focalProportion <= 1);
      assert.ok(sheetBalance.measure > 0 && sheetBalance.measure <= 1);
    }
    assert.equal(email.sheetBalance.align, 'center');
    assert.ok(email.focalProportion > web.focalProportion);
    assert.ok(tui.sheetBalance.measure >= web.sheetBalance.measure);
    assert.equal(Object.hasOwn(web, 'densityHints'), false);
    assert.equal(Object.hasOwn(email, 'densityHints'), false);
    assert.deepEqual(Object.keys(tui.densityHints), ['paneInsetCols', 'paneInsetRows']);
    for (const inset of Object.values(tui.densityHints)) assert.ok(Number.isInteger(inset) && inset >= 0);
  }
  for (const surface of surfaces) {
    const feature = resolveTastePreset('feature', surface);
    const compact = resolveTastePreset('compact', surface);
    assert.ok(feature.spacingCadence.betweenGroups > compact.spacingCadence.betweenGroups);
    assert.ok(feature.focalProportion > compact.focalProportion);
  }
});

test('the catalog and resolved recipes are immutable at every presentation level', () => {
  const profile = TASTE_PRESETS.feature.tui;
  const recipe = resolveTastePreset('feature', 'tui');
  for (const item of [TASTE_PRESETS, TASTE_PRESETS.feature, profile, recipe, recipe.spacingCadence,
    recipe.sheetBalance, recipe.densityHints]) assert.ok(Object.isFrozen(item));
  assert.equal(Reflect.set(recipe.spacingCadence, 'betweenGroups', 0), false);
  assert.equal(Reflect.set(recipe.densityHints, 'paneInsetRows', 50), false);
  assert.deepEqual(resolveTastePreset('feature', 'tui'), recipe);
});

test('rejects unknown, inherited and coercible preset names and surfaces', () => {
  const forbidden = ['__proto__', 'constructor', 'toString', '', undefined, null, Symbol('feature'), ['feature']];
  for (const name of [...forbidden, 'Feature']) {
    assert.throws(() => resolveTastePreset(name, 'web'), /unknown taste preset/);
  }
  for (const surface of [...forbidden, 'mail', 'pdf', 'Web']) {
    assert.throws(() => resolveTastePreset('feature', surface), /unknown taste surface/);
  }
});

test('Web preview preserves canonical prose, field data, placement and authored metadata', () => {
  const { section, schema, doc } = fixture();
  const artifact = { ...section, stage: 1, surface: 'web', schema, doc, recipe: { title: 'Existing metadata' } };
  const original = structuredClone(artifact);
  const preview = applyTastePreset(artifact, 'editorial', 'web');
  assert.deepEqual(artifact, original);
  assert.deepEqual(preview.checkpoint, { stage: 1, ir: original });
  assert.deepEqual(preview.candidate, { stage: 2, ir: original, recipe: resolveTastePreset('editorial', 'web') });
  assert.equal(preview.candidate.ir, preview.checkpoint.ir);
  assert.notEqual(preview.candidate.ir.blocks[0].binding, artifact.blocks[0].binding);
  assert.notEqual(preview.candidate.ir.doc.story, artifact.doc.story);
});

test('Email can preview the mail transform with intact groups, bound values and its ledger', () => {
  const { section, doc, schema } = fixture();
  const mail = transformWebToMail(section, { doc, schema });
  const tagged = { ...mail, surface: 'mail' };
  const { checkpoint, candidate } = applyTastePreset(tagged, 'feature', 'email');
  assert.deepEqual(checkpoint.ir, tagged);
  assert.equal(candidate.recipe.surface, 'email');
  const [node] = candidate.ir.chunks.flatMap(({ nodes }) => nodes);
  assert.deepEqual(node.content.binding, section.blocks[0].binding);
  assert.equal(node.boundFields[0].value, doc.story.title);
  assert.deepEqual(verifyMailIntegrity(section, candidate.ir, { doc, schema }), { ok: true, findings: [] });
  assert.deepEqual(applyTastePreset(mail, 'feature', 'email').checkpoint.ir, mail);
});

test('TUI density hints preserve its cell layout, focus order, fallbacks and field tokens', () => {
  const { section } = fixture();
  const tui = transformWebToTui(section, { cols: 80, frame: 'compact' });
  const { checkpoint, candidate } = applyTastePreset(tui, 'compact', 'tui');
  assert.deepEqual(candidate.recipe.densityHints, { paneInsetCols: 0, paneInsetRows: 0 });
  assert.deepEqual(checkpoint.ir, tui);
  assert.deepEqual(candidate.ir, tui);
  assert.equal(candidate.ir.nodes[0].fieldToken, 'doc.story.title');
  assert.deepEqual(verifyTuiSurfaceIntegrity(candidate.ir), []);
});

test('rollback and switching recipes use the same Stage 1 data without accumulating hints', () => {
  const { section } = fixture();
  const first = applyTastePreset(section, 'compact', 'web');
  const rollback = first.checkpoint;
  const second = applyTastePreset(rollback.ir, 'feature', 'web');
  assert.deepEqual(rollback, { stage: 1, ir: section });
  assert.deepEqual(second.checkpoint, rollback);
  assert.deepEqual(second.candidate.recipe, resolveTastePreset('feature', 'web'));
  assert.deepEqual(second, applyTastePreset(structuredClone(section), 'feature', 'web'));
  assert.throws(() => applyTastePreset(first.candidate, 'feature', 'web'), /expected a Stage 1 artifact/);
});

test('preview snapshots stay independent of later edits to the source', () => {
  const { section, doc } = fixture();
  const source = { ...section, doc };
  const original = structuredClone(source);
  const preview = applyTastePreset(source, 'editorial', 'web');
  const binding = /** @type {object} */ (preview.candidate.ir.blocks[0].binding);
  for (const value of [preview, preview.checkpoint, preview.candidate, preview.candidate.ir,
    preview.candidate.ir.blocks, binding, preview.candidate.ir.doc.story]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.equal(Reflect.set(binding, 'field', 'story.other'), false);
  section.blocks[0].heading = 'A later edit';
  section.blocks[0].binding = { field: 'story.other', mode: 'text' };
  doc.story.title = 'A new edition';
  assert.deepEqual(preview.candidate.ir, original);
  assert.deepEqual(preview.checkpoint.ir, original);
});

test('rejects empty, cross-surface and explicitly non-checkpoint input', () => {
  for (const artifact of [undefined, null, [], {}, new Date(), Object.create({ blocks: [] })]) {
    assert.throws(() => applyTastePreset(artifact, 'compact', 'web'), /nonempty Stage 1 artifact/);
  }
  for (const stage of [0, 2, '1', null]) {
    assert.throws(() => applyTastePreset({ stage }, 'compact', 'web'), /expected a Stage 1 artifact/);
  }
  for (const surface of ['web', 'tui', 'pdf', null]) {
    assert.throws(() => applyTastePreset({ surface }, 'compact', 'email'), /must use the same surface/);
  }
  assert.throws(() => applyTastePreset({ surface: 'mail' }, 'compact', 'web'), /must use the same surface/);
});

test('refuses accessors and non-JSON data before making a preview', () => {
  let reads = 0;
  const artifact = { blocks: [{ get text() { reads++; return 'A heading'; } }] };
  assert.throws(() => applyTastePreset(artifact, 'editorial', 'web'), /checkpoint\.blocks\.0: expected enumerable/);
  assert.equal(reads, 0);
  const cycle = { self: null };
  cycle.self = cycle;
  for (const value of [cycle, Array(1), Infinity, undefined, () => 1, { [Symbol('key')]: 1 }]) {
    assert.throws(() => applyTastePreset({ value }, 'editorial', 'web'), /checkpoint\.value/);
  }
});

test('artifact keys are preserved as data even when they name prototype properties', () => {
  const artifact = JSON.parse('{"stage":1,"surface":"web","__proto__":{"blocks":[]},"constructor":"authored"}');
  const { candidate } = applyTastePreset(artifact, 'editorial', 'web');
  assert.deepEqual(candidate.ir, artifact);
  assert.equal(Object.getPrototypeOf(candidate.ir), Object.prototype);
  assert.equal(Object.hasOwn(candidate.ir, '__proto__'), true);
});
