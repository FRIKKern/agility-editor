import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { transformWebToMail, verifyMailIntegrity } from './mail-transform.js';
import { applyTastePreset, resolveTastePreset, TASTE_PRESETS } from './taste-presets.js';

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
