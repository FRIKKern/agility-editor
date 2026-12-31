import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateTasteTranslation, translateWithTasteOrFallback } from './taste-translate.js';

function web() {
  return {
    surface: 'web',
    schema: {
      type: 'page',
      fields: [
        { name: 'hero.title', type: 'text', title: 'Title' },
        { name: 'hero.link', type: 'url', title: 'Link' },
        { name: 'inventory', type: 'number', title: 'Inventory' },
      ],
    },
    boundFieldRefs: ['inventory'],
    blocks: [{
      type: 'section', id: 'hero', layout: { mode: 'side-by-side' }, blocks: [
        { type: 'heading', id: 'title', heading: 'Plan your visit', level: 1, priority: 'primary',
          readingGroup: 'intro', keepTogether: true, binding: { field: 'hero.title', fallback: 'About the workshop' } },
        { type: 'action', id: 'visit', label: 'Reserve a seat', priority: 'primary', readingGroup: 'intro',
          boundFieldRefs: [{ field: 'hero.link', type: 'url', mode: 'link' }] },
        { type: 'figure', id: 'photo', caption: 'Workshop entrance', alt: 'Two steps by the entrance',
          src: '/entrance.png', priority: 'secondary' },
        { type: 'heading', id: 'access', level: 2, heading: 'Access' },
        { type: 'paragraph', id: 'details', content: { type: 'doc', content: [
          { type: 'paragraph', content: [
            { type: 'text', text: 'Enter at ' }, { type: 'text', text: 'the courtyard.' },
          ] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Doors open at nine.' }] },
        ] } },
      ],
    }],
  };
}

function translation(surface = 'mail') {
  const { blocks, boundFieldRefs } = web();
  const section = blocks[0];
  section.layout = { mode: 'stack' };
  const adaptations = [{ blockId: 'hero', kind: 'stack', reason: 'Fit the available width in reading order.' }];
  const ir = { surface, blocks, boundFieldRefs, adaptations };
  if (surface === 'tui') {
    const { id, caption, alt, priority } = section.blocks[2];
    /** @type {import('../model/types.js').Block[]} */
    const target = section.blocks;
    target[2] = { id, type: 'card', priority, title: caption, body: alt };
    target[4] = { id: 'details', type: 'paragraph', text: 'Enter at the courtyard. Doors open at nine.' };
    adaptations.push(
      { blockId: id, kind: 'figure-card', reason: 'Show the caption and image description in text.' },
      { blockId: 'details', kind: 'plain-text', reason: 'Render inline runs as text in the terminal.' },
    );
  }
  return ir;
}

const children = (ir) => ir.blocks[0].blocks;

for (const surface of ['mail', 'tui']) {
  test(`accepts Web to ${surface} with the original ids, bindings and copy`, () => {
    const source = web();
    const candidate = translation(surface);
    const before = structuredClone({ source, candidate });
    assert.deepEqual(evaluateTasteTranslation(source, candidate, surface), { ok: true, violations: [] });
    const result = translateWithTasteOrFallback(source, candidate, surface, () => assert.fail('Layer 1 ran'));
    assert.equal(result.ir, candidate);
    assert.equal(result.usedFallback, false);
    assert.deepEqual(result.violations, []);
    assert.deepEqual({ source, candidate }, before);
  });
}

function reject(change, code, blockId, surface = 'mail') {
  const source = web();
  const candidate = translation(surface);
  change(candidate, children(candidate));
  const result = evaluateTasteTranslation(source, candidate, surface);
  assert.equal(result.ok, false);
  assert.ok(result.violations.some((v) => v.code === code && v.blockId === blockId && v.path && v.message),
    JSON.stringify(result.violations));
  return { source, candidate, violations: result.violations };
}

test('planted faults in each binding scope cause a real rejection', () => {
  reject((_, blocks) => { delete blocks[0].binding; }, 'binding-lost', 'title');
  reject((_, blocks) => { blocks[1].boundFieldRefs[0].field = 'booking.link'; }, 'binding-lost', 'visit');
  reject((ir) => { ir.boundFieldRefs = []; }, 'binding-lost', undefined);
  reject((_, blocks) => {
    blocks[1].boundFieldRefs = [];
    blocks[2].boundFieldRefs = [{ field: 'hero.link', mode: 'link' }];
  }, 'binding-lost', 'visit');
});

test('rejects incompatible binding mode, type and fallback', () => {
  reject((_, blocks) => { blocks[0].binding.mode = 'rich'; }, 'invalid-binding', undefined);
  reject((ir) => {
    ir.boundFieldRefs = [{ field: 'inventory', type: 'boolean', mode: 'value' }];
    ir.schema = { type: 'page', fields: [{ name: 'inventory', type: 'boolean' }] };
  }, 'binding-changed', undefined);
  reject((_, blocks) => { delete blocks[0].binding.fallback; }, 'binding-changed', 'title');
});

test('accepts equivalent text field types and an explicitly supplied source schema', () => {
  const source = web();
  const sourceSchema = structuredClone(source.schema);
  delete source.schema;
  const ir = translation();
  ir.schema = structuredClone(sourceSchema);
  ir.schema.fields[0].type = 'string';
  assert.deepEqual(evaluateTasteTranslation(source, ir, 'mail', { sourceSchema }), { ok: true, violations: [] });
});

test('detects missing rich text, alternate text, and an entire omitted block', () => {
  reject((_, blocks) => { blocks[4].text = 'Enter at the courtyard.'; }, 'text-lost', 'details', 'tui');
  reject((_, blocks) => { delete blocks[2].body; }, 'text-lost', 'photo', 'tui');
  reject((_, blocks) => { blocks.pop(); }, 'block-lost', 'details');
});

test('copy in another block or in an adaptation reason cannot make up for omitted copy', () => {
  reject((ir, blocks) => {
    blocks[2].body = '';
    blocks[4].text += ' Two steps by the entrance';
    ir.adaptations[1].reason = 'Two steps by the entrance';
  }, 'text-lost', 'photo', 'tui');
});

test('detects priority inversion, demotion and broken author reading groups', () => {
  reject((_, blocks) => { [blocks[1], blocks[2]] = [blocks[2], blocks[1]]; }, 'priority-order', 'photo');
  reject((_, blocks) => { blocks[1].priority = 'secondary'; }, 'priority-order', 'visit');
  reject((_, blocks) => { [blocks[3], blocks[4]] = [blocks[4], blocks[3]]; }, 'reading-order', 'details');
  reject((_, blocks) => {
    blocks.splice(1, 0, { id: 'new', type: 'paragraph', text: 'New information.' });
  }, 'keep-together', 'title');
});

test('detects skipped, invalid, empty and lost headings', () => {
  reject((_, blocks) => { blocks[3].level = 3; }, 'skipped-heading-level', 'access');
  reject((_, blocks) => { blocks[0].level = 2; }, 'skipped-heading-level', 'title');
  reject((_, blocks) => { blocks[3].level = '2'; }, 'invalid-heading-level', 'access');
  reject((_, blocks) => { blocks[3].heading = ' \u200B\uFEFF '; }, 'empty-heading', 'access');
  reject((_, blocks) => { blocks[3].type = 'paragraph'; }, 'heading-lost', 'access');
});

test('requires a ledger and actual explanations for each adapted source id', () => {
  reject((ir) => { delete ir.adaptations; }, 'missing-adaptations', undefined);
  reject((ir) => { ir.adaptations = []; }, 'unexplained-adaptation', 'hero');
  reject((ir) => { ir.adaptations.splice(1, 1); }, 'unexplained-adaptation', 'photo', 'tui');
  reject((ir) => { ir.adaptations[0].reason = ' '; }, 'invalid-adaptation', undefined);
  reject((ir) => { ir.adaptations[0].blockId = 'unknown'; }, 'invalid-adaptation', undefined);
  const source = web();
  const ir = { ...structuredClone(source), surface: 'mail', adaptations: [] };
  assert.deepEqual(evaluateTasteTranslation(source, ir, 'mail'), { ok: true, violations: [] });
});

test('rejects malformed trees, duplicate ids, empty input and surface mismatches', () => {
  assert.equal(evaluateTasteTranslation(null, translation(), 'mail').ok, false);
  assert.equal(evaluateTasteTranslation({ blocks: [] }, { blocks: [], adaptations: [] }, 'mail').ok, false);
  assert.equal(evaluateTasteTranslation(web(), translation(), 'web').ok, false);
  assert.equal(evaluateTasteTranslation(web(), translation(), 'tui').ok, false);
  reject((_, blocks) => { blocks[1].id = blocks[0].id; }, 'invalid-block', undefined);
  reject((_, blocks) => { blocks[0] = null; }, 'invalid-block', undefined);
});

test('runs Layer 1 once on rejection and returns every violation with its result', () => {
  const { source, candidate, violations } = reject((ir, blocks) => {
    delete ir.adaptations;
    delete blocks[0].binding;
  }, 'binding-lost', 'title');
  const fallbackIR = { surface: 'mail', blocks: [] };
  let calls = 0;
  const result = translateWithTasteOrFallback(source, candidate, 'mail', (doc, surface) => {
    calls++;
    assert.equal(doc, source);
    assert.equal(surface, 'mail');
    return fallbackIR;
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { ir: fallbackIR, usedFallback: true, violations });
  assert.equal(result.ir, fallbackIR);
});
