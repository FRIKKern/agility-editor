import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBlockValue } from '../model/binding.js';
import { createM1Page } from '../model/m1-page.js';
import { readingOrder } from '../model/place.js';
import { planTastePatch } from './taste-patch.js';
import { OpRefused } from './place.js';

function draft() {
  const section = createM1Page();
  Object.assign(section.blocks[0], { binding: { field: 'metadata.title', mode: 'text', fallback: 'Local title' } });
  Object.assign(section.blocks[1], {
    binding: { field: 'refinements', mode: 'text' },
    content: { blocks: [{ type: 'text', text: 'Nested copy\u00a0with  spacing.' }] },
    intent: { priority: 2, readingGroup: 'intro', boundFieldRefs: ['refinements'] },
  });
  Object.assign(section.blocks[2], { binding: { field: 'picture', mode: 'media' } });
  return {
    _rev: 'rev-one', offset: -0, metadata: { title: 'A page\nwith a title' },
    refinements: 'An authored value', picture: { src: '/figure.png', alt: 'A triangle' }, sections: [section],
  };
}

const rhythm = { blockId: 'p1', spacingRhythm: /** @type {const} */ ('open') };

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} candidate @param {unknown} [surface] @param {unknown} [checkpoint]
 */
function plan(candidate, surface = 'web', checkpoint = draft()) {
  return planTastePatch(checkpoint, /** @type {import('./taste-patch.js').TasteSurface} */ (surface),
    /** @type {import('./taste-patch.js').Refinement[]} */ (candidate));
}

/** @param {() => unknown} fn @param {string} code @param {string} path */
function refuses(fn, code, path) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof OpRefused);
    assert.equal(error.code, code);
    assert.equal(error.findings[0].path, path);
    return true;
  });
}

for (const surface of /** @type {const} */ (['web', 'email', 'tui'])) {
  test(`plans visual hints and restores the exact authored checkpoint for ${surface}`, () => {
    const checkpoint = draft();
    const before = structuredClone(checkpoint);
    const candidate = [
      { blockId: 'img', mediaFraming: { fit: /** @type {const} */ ('cover'), focal: /** @type {const} */ ([0, 1]) } },
      { ...rhythm, columnBalance: 0.625 },
      { blockId: 'h1', focalEmphasis: 1 },
    ];
    const patch = planTastePatch(checkpoint, surface, candidate);
    assert.equal(patch.stage, 2);
    assert.deepEqual(patch.diffSummary, { surface, changes: [
      { sectionId: 's1', blockId: 'h1', kind: 'focalEmphasis', before: null, after: 1 },
      { sectionId: 's1', blockId: 'p1', kind: 'columnBalance', before: null, after: 0.625 },
      { sectionId: 's1', blockId: 'p1', kind: 'spacingRhythm', before: null, after: 'open' },
      { sectionId: 's1', blockId: 'img', kind: 'mediaFraming', before: null, after: { fit: 'cover', focal: [0, 1] } },
    ] });
    const preview = patch.apply(checkpoint);
    assert.deepEqual(preview, {
      stage: 2, surface, checkpoint: before,
      refinements: candidate.toReversed().map((entry) => ({ sectionId: 's1', ...entry })),
    });
    const [section] = preview.checkpoint.sections;
    assert.deepEqual(readingOrder(section), ['h1', 'p1', 'img', 'a1']);
    assert.deepEqual(section.blocks.slice(0, 3).map((block) => resolveBlockValue(block, preview.checkpoint)),
      [before.metadata.title, before.refinements, before.picture]);
    assert.deepEqual(patch.inverse(structuredClone(preview)), before);
    assert.deepEqual(checkpoint, before);
  });
}

test('TUI half-block hints can opt in or out while keeping the source media and text fallback', () => {
  const checkpoint = createM1Page();
  const image = checkpoint.blocks[2];
  for (const hint of [true, false]) {
    const patch = planTastePatch(checkpoint, 'tui', [{ blockId: image.id, halfBlockHint: hint }]);
    const preview = patch.apply();
    assert.deepEqual(preview.refinements, [{ sectionId: 's1', blockId: image.id, halfBlockHint: hint }]);
    assert.deepEqual(preview.checkpoint.blocks[2], image);
    assert.deepEqual(patch.inverse(preview), checkpoint);
  }
});

test('targets nested blocks in a PortableDoc and permits framing a block with a media binding', () => {
  const checkpoint = { blocks: [{ id: 'group', type: 'group', blocks: [
    { id: 'asset', type: 'field-bound', binding: { field: 'picture', mode: 'media' }, fallback: 'A triangle' },
  ] }] };
  const hint = { blockId: 'asset', mediaFraming: { fit: /** @type {const} */ ('contain') }, halfBlockHint: true };
  const patch = planTastePatch(checkpoint, 'tui', [hint]);
  assert.deepEqual(patch.apply().refinements, [hint]);
  assert.deepEqual(patch.inverse(patch.apply()), checkpoint);
});

test('section ids disambiguate targets and review order follows the authored section sequence', () => {
  const left = createM1Page();
  const right = { ...createM1Page(), id: 'next' };
  const checkpoint = { sections: [left, right] };
  const hints = [{ ...rhythm, sectionId: right.id }, { ...rhythm, sectionId: left.id, focalEmphasis: 0 }];
  const patch = planTastePatch(checkpoint, 'web', hints);
  assert.deepEqual(patch.apply().refinements, hints.toReversed());
  refuses(() => planTastePatch(checkpoint, 'web', [rhythm]), 'target', 'refinements.0');
});

test('caller edits to candidates, diff values, previews and rollbacks cannot change a planned snapshot', () => {
  const checkpoint = draft();
  const before = structuredClone(checkpoint);
  const focal = /** @type {[number, number]} */ ([0.25, 0.75]);
  const candidate = [{ blockId: 'img', mediaFraming: { focal } }];
  const patch = planTastePatch(checkpoint, 'web', candidate);
  const expected = patch.apply();
  assert.notEqual(expected.checkpoint, checkpoint);
  assert.notEqual(expected.refinements[0].mediaFraming.focal, focal);
  const after = /** @type {typeof candidate[0]['mediaFraming']} */ (patch.diffSummary.changes[0].after);
  after.focal[0] = 1;
  focal[0] = 0;
  candidate.push({ blockId: 'h1', mediaFraming: { focal } });
  checkpoint.metadata.title = 'An intervening edit';
  const current = patch.apply();
  current.checkpoint.sections[0].blocks.reverse();
  current.refinements.pop();
  const restored = patch.inverse(expected);
  restored.metadata.title = 'A later edit';
  assert.deepEqual(patch.apply(), expected);
  assert.deepEqual(patch.inverse(expected), before);
  refuses(() => patch.apply(checkpoint), 'stale', 'checkpoint');
});

test('applying and undoing are repeatable on equivalent data with different record key order', () => {
  const checkpoint = draft();
  const equivalent = Object.fromEntries(Object.entries(checkpoint).reverse());
  const patch = planTastePatch(checkpoint, 'web', [rhythm]);
  const preview = patch.apply(checkpoint);
  assert.deepEqual(patch.inverse({ ...preview, checkpoint: /** @type {typeof checkpoint} */ (equivalent) }),
    checkpoint);
  assert.deepEqual(patch.apply(patch.inverse(preview)), preview);
});

test('a later invalid hint refuses a whole batch without touching the checkpoint or candidate', () => {
  const checkpoint = draft();
  const candidate = [rhythm, { blockId: 'img', mediaFraming: { alt: 'Replacement' } }];
  const before = structuredClone({ checkpoint, candidate });
  refuses(() => plan(candidate, 'web', checkpoint), 'refinement', 'refinements.1.mediaFraming');
  assert.deepEqual({ checkpoint, candidate }, before);
});

for (const [key, value] of [
  ['text', 'Other words'], ['content', { blocks: [] }], ['caption', 'Other caption'],
  ['level', 3], ['readingOrder', ['p1', 'h1']], ['order', 0], ['layout', { area: [1, 1, 2, 2] }],
  ['intent', { priority: 1 }], ['binding', { field: 'other' }], ['doc', { refinements: 'Other field value' }],
  ['doc.refinements', 'Other field value'], ['surface', 'pdf'], ['constructor', {}], ['__proto__', {}],
]) {
  test(`rejects the ${key} property alongside allowed hints`, () => {
    refuses(() => plan([{ ...rhythm, [/** @type {string} */ (key)]: value }]), 'refinement', `refinements.0.${key}`);
  });
}

for (const surface of ['markdown', 'pdf', 'docx', 'epub', 'mail', 'WEB', '', null]) {
  test(`rejects a non-Tier-1 surface ${JSON.stringify(surface)}`, () => {
    refuses(() => plan([rhythm], surface), 'surface', 'surface');
  });
}

test('rejects half-block hints on Web and Email and media hints on prose', () => {
  for (const surface of ['web', 'email']) {
    refuses(() => plan([{ blockId: 'img', halfBlockHint: false }], surface), 'surface', 'refinements.0.halfBlockHint');
  }
  refuses(() => plan([{ ...rhythm, halfBlockHint: true }], 'tui'), 'target', 'refinements.0.halfBlockHint');
  refuses(() => plan([{ ...rhythm, mediaFraming: { fit: 'cover' } }]), 'target', 'refinements.0.mediaFraming');
});

for (const [key, values] of Object.entries({
  spacingRhythm: ['-8px', 0, null], focalEmphasis: [-0.1, 1.1, Infinity, NaN, '1'],
  columnBalance: [-0.1, 0, 1.01, '0.5', null], halfBlockHint: ['true', 1, null],
  mediaFraming: [{}, { fit: 'stretch' }, { focal: [0] }, { focal: [0, 1, 1] }, { focal: [0, -0.1] },
    { focal: [0, 1.1] }, { focal: [0, '0.5'] }, { fit: 'cover', binding: {} }, { src: '/other.png' }],
})) {
  test(`rejects invalid values for ${key}`, () => {
    for (const value of values) {
      refuses(() => plan([{ blockId: 'img', [key]: value }], 'tui'), 'refinement', `refinements.0.${key}`);
    }
  });
}

test('rejects missing, mismatched and repeated targets', () => {
  for (const target of [{ blockId: 'missing' }, { blockId: 1 }, { blockId: '' }, { sectionId: 'next' }]) {
    refuses(() => plan([{ ...rhythm, ...target }]), 'target', 'refinements.0');
  }
  refuses(() => plan([rhythm, { ...rhythm, sectionId: 's1' }]), 'target', 'refinements.1');
});

test('rejects empty or malformed checkpoints and refinement lists', () => {
  for (const input of [null, {}, []]) refuses(() => plan(input), 'refinement', 'refinements');
  refuses(() => plan([{ blockId: 'p1' }]), 'refinement', 'refinements.0');
  refuses(() => plan([null]), 'refinement', 'refinements.0');
  refuses(() => plan(new Array(1)), 'refinement', 'refinements');
  refuses(() => plan([rhythm], 'web', { sections: [] }), 'checkpoint', 'checkpoint');
  refuses(() => plan([rhythm], 'web', { sections: [{ blocks: [] }] }), 'checkpoint', 'checkpoint.sections.0');
  refuses(() => plan([rhythm], 'web', { blocks: [{ id: 'p1' }] }), 'checkpoint', 'checkpoint.blocks.0');
  refuses(() => plan([rhythm], 'web', { blocks: [{ id: 'p1', type: 'group', blocks: {} }] }),
    'checkpoint', 'checkpoint.blocks.0.blocks');
});

test('refuses concealed properties and accessors without evaluating them', () => {
  const accessor = { ...rhythm, get focalEmphasis() { throw new Error('accessor was evaluated'); } };
  const hidden = Object.defineProperty({ ...rhythm }, 'text', { value: 'Hidden edit' });
  const cyclic = { ...rhythm, next: {} };
  cyclic.next = cyclic;
  refuses(() => plan([accessor]), 'refinement', 'refinements.0');
  refuses(() => plan([hidden]), 'refinement', 'refinements.0');
  refuses(() => plan([cyclic]), 'refinement', 'refinements.0.next');
  refuses(() => plan([{ ...rhythm, [Symbol('hidden')]: true }]), 'refinement', 'refinements.0');
});

test('rollback refuses a preview with drift in prose, reading order, bindings, surface, or refinements', () => {
  const patch = planTastePatch(draft(), 'web', [rhythm]);
  for (const change of [
    (preview) => { preview.checkpoint.sections[0].blocks[0].heading = 'Edited text'; },
    (preview) => { preview.checkpoint.sections[0].blocks.reverse(); },
    (preview) => { preview.checkpoint.sections[0].blocks[0].binding.field = 'other'; },
    (preview) => { preview.checkpoint.picture.alt = 'Edited field'; },
    (preview) => { preview.checkpoint.offset = 0; },
    (preview) => { preview.surface = 'email'; },
    (preview) => { preview.refinements[0].spacingRhythm = 'compact'; },
  ]) {
    const preview = patch.apply();
    change(preview);
    const before = structuredClone(preview);
    refuses(() => patch.inverse(preview), 'stale', 'preview');
    assert.deepEqual(preview, before);
  }
});
