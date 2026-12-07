import test from 'node:test';
import assert from 'node:assert/strict';
import { planTurnInto } from './contracts.js';

test('the Seam 2 map goes from source fields to nested destination slots', () => {
  const source = { id: 'b9', type: 'callout', subtitle: 'Details', title: 'Updates' };
  assert.deepEqual(planTurnInto(source, 'cards', { title: 'slots.title' }), {
    fields: { slots: { title: 'Updates' } },
    drops: ['subtitle'],
  });
});

test('the plan copies exact values and lists all unmapped fields in sorted order', () => {
  const source = {
    id: 'b9', type: 'heading', text: 'Fallback', level: 2, heading: 'Title',
    content: [{ type: 'strong', text: 'Title' }], extra: { hidden: true },
  };
  const plan = planTurnInto(source, 'paragraph', { heading: 'text', content: 'content' });
  assert.deepEqual(plan, {
    fields: { text: 'Title', content: [{ type: 'strong', text: 'Title' }] },
    drops: ['extra', 'level', 'text'],
  });
  assert.notStrictEqual(plan.fields.content, source.content);
});

test('a partial source slot reports unmapped siblings, including unknown nested data', () => {
  const source = {
    id: 'b9', type: 'cards',
    slots: { title: 'Updates', body: [{ text: 'More' }], media: { src: 'photo.png', alt: 'Sea' } },
    'slots.title': 'A distinct legacy key',
  };
  assert.deepEqual(planTurnInto(source, 'callout', { 'slots.title': 'title' }), {
    fields: { title: 'Updates' },
    drops: ['slots.body', 'slots.media', 'slots\\.title'],
  });
});

test('contracts cover the page block types and keep media bindings across figure and image', () => {
  /** @type {[string, string, unknown][]} */
  const cases = [
    ['heading', 'level', 2],
    ['paragraph', 'align', 'start'],
    ['action', 'href', '/more'],
    ['quote', 'attribution', 'Source'],
    ['callout', 'tone', 'info'],
    ['cards', 'items', []],
    ['figure', 'caption', 'Sea'],
    ['image', 'src', 'photo.png'],
  ];
  for (const [target, field, value] of cases) {
    const map = { value: field };
    assert.deepEqual(planTurnInto({ id: 'b', type: 'paragraph', value }, target, map), {
      fields: { [field]: value }, drops: [],
    }, target);
  }
  const binding = { field: 'hero.media', mode: 'media', fallback: 'placeholder.png' };
  for (const [from, to] of [['figure', 'image'], ['image', 'figure']]) {
    const plan = planTurnInto({ id: 'b', type: from, src: 'photo.png', binding }, to, { src: 'src' });
    assert.deepEqual(plan, { fields: { src: 'photo.png', binding }, drops: [] });
    assert.notStrictEqual(plan.fields.binding, binding);
  }
});

test('bindings carry only when their mode fits both contracts', () => {
  const bind = (type, binding, target) => planTurnInto({ id: 'b', type, binding }, target, {});
  const inferred = { field: 'hero.title' };
  const text = { ...inferred, mode: 'text' };
  assert.deepEqual(bind('heading', inferred, 'paragraph'), { fields: { binding: inferred }, drops: [] });
  assert.deepEqual(bind('paragraph', text, 'heading'), { fields: { binding: text }, drops: [] });
  for (const binding of [inferred, { field: 'hero.title', mode: 'rich' }, { field: 'hero.title', mode: 'media' }]) {
    assert.deepEqual(bind('paragraph', binding, 'heading'), { fields: {}, drops: ['binding'] });
  }
  assert.deepEqual(bind('heading', text, 'cards'), { fields: {}, drops: ['binding'] });
  assert.deepEqual(bind('heading', { mode: 'text' }, 'paragraph'), { fields: {}, drops: ['binding'] });
});

test('unknown block types and invalid paths are refused', () => {
  const source = { id: 'b9', type: 'heading', text: 'One', heading: 'Two' };
  for (const type of ['unknown', 'constructor', '__proto__']) {
    assert.throws(() => planTurnInto(source, type, {}), { code: 'type' });
    assert.throws(() => planTurnInto({ ...source, type }, 'heading', {}), { code: 'type' });
  }
  /** @type {unknown[]} */
  const maps = [
    null, [], { missing: 'text' }, { id: 'text' }, { type: 'text' }, { binding: 'text' },
    { text: 'binding' }, { text: 'id' }, { text: 'slots.unknown' }, { text: '__proto__.text' },
    { text: 'text', heading: 'text' }, { toString: 'text' },
  ];
  for (const map of maps) {
    const invalid = /** @type {Record<string, string>} */ (map);
    assert.throws(() => planTurnInto(source, 'paragraph', invalid), { code: 'map' });
  }
});
