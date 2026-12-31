// What a row of "+ Block" is to a screen reader and to the eye, and a block of an app's own among them. No app can put
// one in the menu yet: it shows what the catalogue has as the page loads. So this one is put in there first.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { admitBlockTemplate, COMPOSITIONS } from '../core/block-template-catalog.js';
import { createM1Page } from '../model/m1-page.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const own = admitBlockTemplate({ id: 'opening-hours', title: 'Opening hours', group: 'basics', members: [
  { key: 'hours', block: { type: 'list', items: ['Monday to Friday', 'Saturday'] }, wide: [1, 1, 2, 17] }] });
if (!own.ok) throw new Error('the made-up block was refused');
const builtIn = COMPOSITIONS.map(({ metadata }) => metadata);
COMPOSITIONS.push(own.composition);
const { createBlockPalette } = await import('./block-palette.js');

const { window } = new JSDOM('');
/** @type {any[]} */ const plans = [];
const palette = createBlockPalette(window.document, { onInsert: (plan) => plans.push(plan) }), { panel } = palette;
palette.sync({ section: createM1Page(), frame: 'wide' });
window.document.body.append(panel);
const slotOf = (/** @type {string} */ id) => /** @type {HTMLElement} */ (
  panel.querySelector(`[data-template-id=${id}] [data-slot=button]`));
const press = (/** @type {string} */ id) => slotOf(id).dispatchEvent(new window.Event('click'));

test('each row is one button that a screen reader reads with its name, its words and its group', () => {
  for (const { id, title } of builtIn) {
    const slot = slotOf(id), item = slot.closest('li');
    equal(item?.querySelectorAll('ui-button, button, a, h4').length, 1, `${title}: the row is the button`);
    equal(slot.getAttribute('aria-label'), `Add ${title}`);
    const words = panel.querySelector(`[id="${slot.getAttribute('aria-describedby')}"]`)?.textContent ?? '';
    ok(words, `${title} has words`);
    ok(slot.textContent?.endsWith(title + words), 'they are what the eye reads too');
    const list = item?.parentElement, group = list?.parentElement?.querySelector('h3')?.textContent;
    deepEqual([list?.getAttribute('role'), list?.getAttribute('aria-label')], ['list', group]);
  }
  equal(new Set([...panel.querySelectorAll('[id]')].map(({ id }) => id)).size, 13);
});

test('no words are ever cut: they go under the name where they have no room beside it', () => {
  for (const node of /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll('li [style]'))) {
    doesNotMatch(node.style.cssText, /ellipsis|nowrap|overflow: hidden|line-clamp/);
  }
  const text = /** @type {HTMLElement} */ (slotOf('quote').lastElementChild);
  equal(text.style.flexWrap, 'wrap');
  match(/** @type {HTMLElement} */ (text.lastElementChild).style.flex, /^1 1 13\.5rem$/);
  match(slotOf('quote').style.minHeight, /var\(--row, 9\)/, 'a finger gets 11 units, 44 px');
});

test('an app’s own block without words or a drawing has a row like the others, last in its group, and is added', () => {
  const slot = slotOf('opening-hours');
  equal(slot.getAttribute('aria-label'), 'Add Opening hours');
  equal(slot.hasAttribute('aria-describedby'), false, 'no words are made up for it');
  equal(slot.textContent, 'Opening hours');
  equal(slot.children.length, 2);
  const [space, text] = /** @type {HTMLElement[]} */ ([...slot.children]);
  deepEqual([space.style.width, space.textContent, text.childElementCount], ['1rem', '', 1]);
  equal(slot.style.cssText, slotOf('action').style.cssText);
  equal(slot.closest('ul')?.getAttribute('aria-label'), 'Basics');
  equal(slot.closest('ul')?.lastElementChild, slot.closest('li'));
  press('opening-hours');
  deepEqual(plans.at(-1).blockIds, ['opening-hours-hours-1']);
  equal(plans.at(-1).label, 'Inserted Opening hours');
});

test('the row a filter chooses is scrolled into sight, and again when the menu has its new height', () => {
  const box = window.document.createElement('div'), field = panel.querySelector('input');
  const rows = () => [...panel.querySelectorAll('li:not([hidden])')];
  let height = 300;
  Object.defineProperty(box, 'clientHeight', { get: () => height });
  Object.defineProperty(palette.head, 'offsetHeight', { value: 56 });
  for (const item of panel.querySelectorAll('li')) {
    Object.defineProperty(item, 'offsetHeight', { value: 36 });
    Object.defineProperty(item, 'offsetTop', { get: () => 56 + 36 * rows().indexOf(item) });
  }
  window.document.body.append(box);
  box.append(panel);
  const inSight = () => {
    const item = /** @type {HTMLElement} */ (panel.querySelector('[aria-current]')?.closest('li'));
    const end = item.offsetTop + item.offsetHeight;
    return item.offsetTop >= box.scrollTop + 56 && end <= box.scrollTop + height;
  };
  const type = (/** @type {string} */ words) => {
    field.value = words;
    field.dispatchEvent(new window.Event('input'));
  };
  palette.reset();
  box.scrollTop = 250;
  equal(inSight(), false, 'the author has scrolled to the end');
  type('h');
  ok(rows().length > 9, 'most rows stay');
  ok(inSight(), 'what Enter adds is seen');
  // a menu so low that the chosen row, whichever it is, no longer fits where it was
  box.scrollTop = 250;
  palette.fitted();
  ok(inSight(), 'the menu has its new height');
  box.scrollTop = 250;
  palette.fitted();
  equal(box.scrollTop, 250, 'after that the author’s own scrolling is left alone');
  type('');
  window.document.body.append(panel);
});

test('every block that could be added before can be added still', () => {
  plans.length = 0;
  for (const { id } of builtIn) press(id);
  deepEqual(plans.map(({ label }) => label), builtIn.map(({ title }) => `Inserted ${title}`));
});
