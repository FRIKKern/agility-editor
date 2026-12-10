import assert from 'node:assert/strict';
import test from 'node:test';
import { planMailPreview } from './mail-preview.js';

const section = (blocks) => ({ id: 'story', type: 'section', blocks });

test('reads the prose of heroes, cards, callouts and quotes, never a title, caption, metric or action', () => {
  const examples = [
    { type: 'hero', slots: { title: 'This week', body: 'See the schedule' }, expected: 'See the schedule' },
    { type: 'cards', items: [{}, { slots: { title: 'Card', body: 'This week' } }], expected: 'This week' },
    { type: 'callout', title: 'Note', slots: { body: 'Office hours' }, expected: 'Office hours' },
    { type: 'callout', tone: 'metric', title: '42', text: 'plots tended', expected: '' },
    { type: 'quote', text: 'Grow what you eat', attribution: 'A member', expected: 'Grow what you eat' },
    { type: 'list', items: ['Seed swap', 'Compost'], expected: 'Seed swap' },
    { type: 'figure', child: { caption: 'View from the summit' }, expected: '' },
    { type: 'heading', heading: 'This month', level: 2, expected: '' },
    { type: 'action', href: '/agenda', label: 'See the agenda', expected: '' },
  ];
  for (const { expected, ...block } of examples) {
    assert.equal(planMailPreview(section([{ id: 'lead', ...block }])).checkpoint.preheader.text, expected);
  }
});
