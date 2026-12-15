import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession } from './session.js';
import { createStack } from '../history/stack.js';
import { validateSection } from '../model/place.js';
import { auditFluidImport, importFluidSection } from '../ops/import-fe.js';
import { applySectionOp } from '../ops/patch-block.js';

const source = {
  id: 'intro', items: [{ id: 'title', type: 'heading', heading: 'Welcome',
    wide: { rowStart: 1, colStart: 1, rowEnd: 2, colEnd: 25 } }],
};
const inset = () => importFluidSection({ ...source, bgWidth: 'inset' });
const change = { op: 'set-section-variant', section: source.id, variant: 'inset' };

test('Fluid width maps to one section variant, preserving both pinned frames and the omitted default', () => {
  const original = importFluidSection(source);
  assert.deepEqual(validateSection(original), []);
  assert.ok(!Object.hasOwn(original, 'variant'));
  for (const [bgWidth, variant] of [['inset', 'inset'], ['full-bleed', 'wide']]) {
    const section = importFluidSection(Object.freeze({ ...source, bgWidth }));
    assert.deepEqual(section, { ...original, variant });
    assert.deepEqual(importFluidSection({ ...source, variant }), section);
    assert.deepEqual(validateSection(section), []);
    assert.deepEqual(auditFluidImport(section), { ok: true, findings: [] });
  }
});

test('validation, audit and import reject malformed widths and conflicting representations', () => {
  for (const variant of [null, false, 0, {}, ['inset'], 'compact', ' inset', 'inset; display: none']) {
    const section = { ...inset(), variant };
    const findings = validateSection(section);
    assert.deepEqual(findings.map(({ code, path }) => [code, path]), [['variant', 'variant']]);
    assert.deepEqual(auditFluidImport(section), { ok: false, findings });
    for (const field of ['variant', 'bgWidth']) {
      assert.throws(() => importFluidSection({ ...source, [field]: variant }),
        { name: 'OpRefused', code: 'fluid-import', message: new RegExp('source\\.' + field) });
    }
  }
  for (const bad of [{ bgWidth: 'wide' }, { variant: 'full-bleed' }, { bgWidth: 'inset', variant: 'wide' }])
    assert.throws(() => importFluidSection({ ...source, ...bad }), { code: 'fluid-import' });
  let reads = 0;
  assert.throws(() => importFluidSection({ ...source, get bgWidth() { reads++; return 'inset'; } }),
    { code: 'fluid-import' });
  assert.equal(reads, 0);
});

test('one width gesture round-trips omission and explicit wide through section dispatch and history', () => {
  for (const before of [importFluidSection(source), importFluidSection({ ...source, variant: 'wide' })]) {
    const saved = structuredClone(before);
    const stack = createStack({ apply: applySectionOp });
    const { section } = stack.gesture(before, 'Inset section', [change]);
    assert.deepEqual(before, saved);
    assert.deepEqual(section, inset());
    assert.equal(stack.steps().length, 1);
    const undone = stack.undo(section).section;
    assert.deepEqual(undone, saved);
    assert.deepEqual(stack.redo(undone).section, section);
    const widened = applySectionOp(section, { ...change, variant: 'wide' });
    assert.deepEqual(widened.section, { ...saved, variant: 'wide' });
    assert.deepEqual(widened.inverse, change);
    const cleared = applySectionOp(section, { ...change, variant: null });
    assert.deepEqual(cleared.section, importFluidSection(source));
    assert.deepEqual(cleared.inverse, change);
  }
});

test('wrong targets and malformed edits abort the gesture without recording the preceding width change', () => {
  const stack = createStack();
  const before = importFluidSection(source);
  for (const invalid of [{ section: 'other' }, { variant: 'compact' }, { variant: undefined }, { variant: 2 }]) {
    assert.throws(() => stack.gesture(before, 'Inset section', [change, { ...change, ...invalid }]),
      { name: 'OpRefused' });
    assert.deepEqual(stack.steps(), []);
    assert.deepEqual(before, importFluidSection(source));
  }
});

test('session width edits target one section and undo and redo with fresh revisions', () => {
  const sections = [importFluidSection(source), { ...importFluidSection(source), id: 'body' }];
  const session = createSession({ _rev: 'a', type: 'page', sections }, { type: 'page', fields: [] });
  const edit = /** @type {const} */ ({ op: 'set-section-variant', variant: 'inset' });
  assert.equal(session.applyUserOp(edit, { ifRev: 'a', rev: 'b' }).ok, false);
  assert.ok(session.applyUserOp({ ...edit, section: 'intro' }, { ifRev: 'a', rev: 'b' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections, [inset(), sections[1]]);
  assert.ok(session.undo({ ifRev: 'b', rev: 'c' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections, sections);
  assert.ok(session.redo({ ifRev: 'c', rev: 'd' }).ok);
  assert.deepEqual(session.getSnapshot().doc.sections, [inset(), sections[1]]);
});
