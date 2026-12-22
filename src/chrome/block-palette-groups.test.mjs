// The palette's groups: one-block Basics first, as a row of one-word buttons, then two and three columns, two
// buttons under one line of words, then the Layouts, each titled and described. The filter hides a group with nothing left to show.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listBlockTemplates } from '../core/block-templates.js';
import { createM1Page } from '../model/m1-page.js';
import { createMockDoc } from '../../test-support/palette-dom.mjs';
import { createBlockPalette } from './block-palette.js';

const BASICS = ['heading', 'paragraph', 'image', 'quote', 'action'], SIDE = ['two-columns', 'three-columns'];

function mount() {
  /** @type {any[]} */ const plans = [];
  const palette = createBlockPalette(/** @type {any} */ (createMockDoc()), { onInsert: (plan) => plans.push(plan) });
  const panel = /** @type {any} */ (palette.panel);
  const [field, , ...groups] = panel.children;
  const input = field.children[1].children[0];
  const items = () => groups.flatMap((group) => group.children.at(-1).children);
  return {
    palette, groups, plans, items,
    visible: () => items().filter(({ hidden }) => !hidden).map((item) => item.dataset.templateId),
    filter(/** @type {string} */ value) {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    },
  };
}

test('Basics come first as buttons named for what they add, then the columns, then Layouts, under headings', () => {
  const { groups } = mount();
  assert.deepEqual(groups.map(({ tag, dataset, children: [heading, ...rest] }) => [tag, dataset.group, heading.tag,
    heading.textContent, rest.at(-1).tag, rest.at(-1).getAttribute('aria-label')]), [
    ['div', 'basics', 'h3', 'Basics', 'ul', 'Basics'],
    ['div', 'side', 'h3', 'Side by side', 'ul', 'Side by side'],
    ['div', 'layouts', 'h3', 'Layouts', 'ul', 'Layouts'],
  ]);
  const [basics, side, layouts] = groups.map(({ children }) => children.at(-1).children);
  assert.deepEqual(groups[1].children.map(({ tag, textContent }) => tag === 'p' && textContent).filter(Boolean),
    ['Each with a picture, a heading and a text.']);
  assert.deepEqual(side.map((item) => item.dataset.templateId), SIDE);
  assert.deepEqual(basics.map((item) => item.dataset.templateId), BASICS);
  assert.deepEqual(layouts.map((item) => item.dataset.templateId),
    ['hero', 'split-feature', 'callout-card', 'metric-strip', 'list', 'form-group']);
  for (const item of [...basics, ...side]) {
    const { title } = listBlockTemplates().find(({ id }) => id === item.dataset.templateId);
    const [add, ...rest] = item.children;
    assert.deepEqual(rest, [], 'one button, with no description');
    assert.equal(add.tag, 'ui-button');
    assert.equal(add.getAttribute('aria-label'), `Add ${title}`);
    assert.equal(add.children[0].dataset.slot, 'button');
    assert.equal(add.children[0].textContent, title, 'its words are in its name');
  }
});

test('the filter reaches the basics by name, kind and group, and hides a group with no match', () => {
  const { groups, visible, filter } = mount();
  const hidden = () => groups.map((group) => group.hidden);
  filter('quote');
  assert.deepEqual(visible(), ['quote']);
  assert.deepEqual(hidden(), [false, true, true]);
  filter('basics');
  assert.deepEqual(visible(), BASICS);
  filter('picture caption');
  assert.deepEqual(visible(), ['image']);
  filter('side by side');
  assert.deepEqual(visible(), SIDE);
  assert.deepEqual(hidden(), [true, false, true]);
  filter('forms instructions');
  assert.deepEqual(visible(), ['form-group']);
  assert.deepEqual(hidden(), [true, true, false]);
  filter('');
  assert.deepEqual(hidden(), [false, false, false]);
});

test('each basic plans one block against the page it is offered for', () => {
  const { palette, plans, items } = mount();
  const section = createM1Page();
  palette.sync({ section, frame: 'wide' });
  for (const item of items().slice(0, BASICS.length)) item.children[0].children[0].dispatchEvent(new Event('click'));
  assert.deepEqual(plans.map(({ label, blockIds }) => [label, blockIds]),
    BASICS.map((id, i) => [`Inserted ${['Heading', 'Paragraph', 'Image', 'Quote', 'Action'][i]}`, [`${id}-block-1`]]));
  assert.ok(plans.every(({ inverse }) => inverse.section === section));
});
