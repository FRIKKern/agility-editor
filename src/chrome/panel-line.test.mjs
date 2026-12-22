// The panel's line under the page: what it holds, that the form opens over it without moving it, and that what the
// closed form has to say is said in the bar.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openForm, mountPanelLine } from './panel-line.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const button = (/** @type {string} */ name) => `<ui-button aria-label="${name}">
  <span data-slot="button">${name}</span></ui-button>`;
const field = (/** @type {string} */ name, /** @type {string} */ label) => `<ui-field>
  <ui-field-label>${label}</ui-field-label><ui-input><input name="${name}"></ui-input>
  <ui-field-description>Hint</ui-field-description></ui-field>`;

/** @param {import('node:test').TestContext} t @param {boolean} [wide] @param {boolean} [column] */
function page(t, wide = true, column = false) {
  const { window } = new JSDOM(`<main style="display:${column ? 'grid' : 'block'}"><bp-agility>
    <div data-slot="agility-bar"></div></bp-agility><aside class="inspector">
    <section data-slot="agility-block-inspector"><div data-slot="agility-panel-add"><h2>Heading</h2>
    <ui-popover-trigger>
    <button>+ Block</button></ui-popover-trigger></div><p data-slot="agility-block-empty" hidden></p>
    <div data-block-type="heading">${field('heading', 'Heading')}${field('level', 'Level')}${
    field('anchor', 'Link target')}</div><p data-slot="agility-block-errors"></p>
    <div data-slot="agility-block-actions">${button('Apply')}<ui-button data-slot="agility-place-toggle"
    aria-label="Layout">
    <span data-slot="button" aria-expanded="false">Layout</span></ui-button>${button('Delete block')}
    <p hidden></p></div></section></aside></main>`);
  t.after(() => window.close());
  window.matchMedia = /** @type {any} */ (() => ({ matches: wide, addEventListener() {} }));
  const doc = window.document, one = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const editor = one('bp-agility'), inspector = one('.inspector');
  mountPanelLine({ doc, editor, inspector });
  const order = () => [...inspector.querySelectorAll('button, ui-button, input')]
    .filter((node) => !node.closest('[hidden]') && !(node.closest('[data-form]') && !inspector.hasAttribute('data-open')
      && inspector.hasAttribute('data-line')))
    .map((node) => node.getAttribute('aria-label') ?? node.getAttribute('name') ?? node.textContent);
  const press = (/** @type {string} */ name) => one(`ui-button[aria-label="${name}"] [data-slot=button]`)
    .dispatchEvent(new window.Event('click', { bubbles: true }));
  return { doc, one, inspector, order, press };
}

test('the line has the level, Details, Layout and, last, Delete block; the form opens over it', (t) => {
  const { order, press, one } = page(t);
  const line = ['Details', 'Layout', 'Delete block'];
  deepEqual(order(), ['+ Block', 'level', ...line]);
  press('Details');
  deepEqual(order(), ['+ Block', 'heading', 'level', 'anchor', 'Apply', ...line], 'nothing has moved in the page');
  equal(one('ui-button[aria-label=Details] span').getAttribute('aria-expanded'), 'true');
  press('Details');
  deepEqual(order(), ['+ Block', 'level', ...line]);
});

test('on a phone the line has + Block and Details, and the form the rest', (t) => {
  const { order, press, inspector } = page(t, false);
  equal(inspector.getAttribute('data-line'), 'phone'); // index.html hides the line's fields there
  press('Details');
  deepEqual(order(), ['+ Block', 'heading', 'level', 'anchor', 'Apply', 'Layout', 'Delete block', 'Details']);
});

test('beside the page there is no line, and nothing has moved', (t) => {
  const { order, inspector } = page(t, true, true);
  equal(inspector.hasAttribute('data-line'), false);
  deepEqual(order(), ['+ Block', 'heading', 'level', 'anchor', 'Apply', 'Layout', 'Delete block']);
});

test('a form closed over a wrong field says so in the bar, and the button goes to it', async (t) => {
  const { doc, one, press, inspector } = page(t);
  press('Details');
  const wrong = /** @type {HTMLElement} */ (one('[name=anchor]').closest('ui-field'));
  wrong.toggleAttribute('invalid', true);
  await setTimeout(5);
  const said = () => one('[data-slot=agility-said-line]').textContent ?? '';
  ok(!said().includes('not saved'), 'open, the form says it itself');
  press('Details');
  ok(said().includes('Link target not saved.'));
  press('Go to Link target');
  equal(inspector.hasAttribute('data-open'), true);
  equal(doc.activeElement?.getAttribute('name'), 'anchor');
  wrong.toggleAttribute('invalid', false);
  press('Details');
  await setTimeout(5);
  ok(!said().includes('not saved'), 'mended, it is gone');
});

test('what puts the focus in a field opens the form first, and the focus on + Block stays', (t) => {
  const { doc, one, inspector } = page(t);
  one('ui-popover-trigger button').focus();
  openForm(inspector);
  equal(inspector.hasAttribute('data-open'), true);
  equal(doc.activeElement?.textContent, '+ Block');
});
