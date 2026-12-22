// The panel's line under the page: what it holds, that the order in the page is the order you see, that a press by key
// goes on to the first field, and that what the closed form has to say is said in the bar, before any answer.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { NARROW } from './panel-add.js';
import { openForm, mountPanelLine } from './panel-line.js';
import { NO_DESCRIPTION } from './picture-words.js';
import { putSaid, stopSaid } from './said-place.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const button = (/** @type {string} */ name) => `<ui-button aria-label="${name}">
  <span data-slot="button">${name}</span></ui-button>`;
const field = (/** @type {string} */ name, /** @type {string} */ label, more = '') => `<ui-field>
  <ui-field-label>${label}</ui-field-label><ui-input><input data-slot="input" name="${name}"></ui-input>
  <ui-field-description>Hint</ui-field-description>${more}</ui-field>`;
const note = `<div data-slot="agility-picture-note"><p>${NO_DESCRIPTION}</p>
  ${button('Use the old description')}</div>`;
const heading = field('heading', 'Heading') + field('level', 'Level') + field('anchor', 'Link target');
const picture = `<ui-field><ui-field-label>Image URL</ui-field-label>
  <ui-input><input data-slot="input" name="src"></ui-input>
  <ui-field-error role="alert" hidden>Wrong.</ui-field-error><p role="status"></p><p role="alert" hidden></p>
  <ui-field-description role="status" hidden></ui-field-description>
  <div>${button('Choose image…')}</div></ui-field>${field('alt', 'Alt text', note)}`;

/** @param {import('node:test').TestContext} t
 * @param {{ wide?: boolean, column?: boolean, large?: boolean, fields?: string }} [how] `large`: text so large that a
 * phone's line has two rows */
function page(t, { wide = true, column = false, large = false, fields = heading } = {}) {
  const { window } = new JSDOM(`<main style="display:${column ? 'grid' : 'block'}"><bp-agility>
    <div data-slot="agility-bar"></div></bp-agility><aside class="inspector">
    <section data-slot="agility-block-inspector"><div data-slot="agility-panel-add"><h2>Heading</h2>
    <ui-popover-trigger><button data-slot="popover-trigger">+ Block</button></ui-popover-trigger></div>
    <p data-slot="agility-block-empty" hidden></p><div data-block-type="heading">${fields}</div>
    <p data-slot="agility-block-errors"></p><div data-slot="agility-block-actions">${button('Apply')}
    <ui-button data-slot="agility-place-toggle" aria-label="Layout">
    <span data-slot="button" aria-expanded="false">Layout</span></ui-button>${button('Delete block')}
    <p id="agility-delete-note-1" hidden>Only block.</p></div>
    <div data-slot="agility-place-disclosure" hidden>${field('row', 'Row')}</div></section></aside></main>`);
  let narrow = () => {};
  const media = { matches: wide, addEventListener: (/** @type {string} */ _, /** @type {() => void} */ run) => {
    narrow = run;
  } };
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ query) =>
    query === NARROW ? { matches: large } : media);
  const doc = window.document, one = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const editor = one('bp-agility'), inspector = one('.inspector'), popover = { open: false };
  t.after(() => { stopSaid(editor); window.close(); });
  const toggle = one('[aria-label=Layout] span'), numbers = one('[data-slot=agility-place-disclosure]');
  toggle.addEventListener('click', () => {
    numbers.hidden = !numbers.hidden;
    toggle.setAttribute('aria-expanded', String(!numbers.hidden));
  });
  /** @type {string[]} */ const heard = [];
  mountPanelLine({ doc, editor, inspector, popover, say: (words) => heard.push(words) });
  /** What can be reached, in the page's order. */
  const order = () => [...inspector.querySelectorAll('button, ui-button, input')]
    .filter((node) => !node.closest('[hidden]') && !(node.closest('[data-form]')
      && inspector.matches('[data-line]:not([data-open])')))
    .map((node) => node.getAttribute('aria-label') ?? node.getAttribute('name') ?? node.textContent);
  /** @param {string} name @param {string} [key] */
  const press = (name, key) => {
    const slot = one(`ui-button[aria-label="${name}"] [data-slot=button]`);
    if (key) slot.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
    else {
      slot.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
      /** @type {HTMLElement | null} */ (doc.activeElement)?.blur();
    }
    slot.click();
  };
  const at = () => doc.activeElement?.getAttribute('name') ?? doc.activeElement?.textContent;
  const said = () => [...one('[data-slot=agility-said-line]').children]
    .filter((node) => !(/** @type {HTMLElement} */ (node).hidden)).map((node) => node.textContent).join(' ');
  /** The observers have run, and what they queued. */
  const heardOf = async () => { for (let turn = 0; turn < 5; turn++) await null; };
  const narrower = () => { media.matches = false; narrow(); };
  return { doc, one, editor, inspector, popover, heard, order, press, at, said, heardOf, narrower };
}

test('the order in the page is the order you see, closed and open', (t) => {
  const { order, press, one } = page(t), line = ['Details', 'Layout', 'Delete block'];
  deepEqual(order(), ['+ Block', 'level', ...line]);
  press('Details');
  deepEqual(order(), ['heading', 'level', 'anchor', 'Apply', '+ Block', ...line]);
  equal(one('ui-button[aria-label=Details] span').getAttribute('aria-expanded'), 'true');
  press('Layout');
  deepEqual(order(), ['heading', 'level', 'anchor', 'Apply', 'row', '+ Block', ...line]);
  press('Details');
  deepEqual(order(), ['+ Block', 'level', ...line]);
  equal(one('[aria-label=Layout] span').getAttribute('aria-expanded'), 'false', 'Layout closed with the form');
});

test('on a phone the line has + Block and Details, and the form the rest', (t) => {
  const { order, press, inspector } = page(t, { wide: false });
  equal(inspector.getAttribute('data-line'), 'phone'); // index.html hides level
  press('Details');
  deepEqual(order(), ['heading', 'level', 'anchor', 'Apply', 'Layout', 'Delete block', '+ Block', 'Details']);
});

test('with large text on a phone the name has a row of its own, in the same order', (t) => {
  const { order, press, one, inspector } = page(t, { wide: false, large: true });
  const rows = () => [one('[data-slot=agility-panel-add]').style.display, one('h2').style.flex];
  deepEqual(rows(), ['contents', '1 1 100%']);
  deepEqual(order(), ['+ Block', 'level', 'Details']); // index.html hides level
  const high = inspector.style.getPropertyValue('--line');
  ok(high);
  press('Details');
  deepEqual(rows(), ['contents', '1 1 100%']);
  equal(inspector.style.getPropertyValue('--line'), high);
  deepEqual(order().slice(-2), ['+ Block', 'Details']);
});

test('beside the page there is no line, and nothing has moved', (t) => {
  const { order, inspector } = page(t, { column: true });
  equal(inspector.hasAttribute('data-line'), false);
  deepEqual(order(), ['+ Block', 'heading', 'level', 'anchor', 'Apply', 'Layout', 'Delete block']);
});

test('a press by key goes on to the first field that came; by mouse or touch the focus stays', (t) => {
  const { press, at, doc } = page(t);
  press('Details');
  equal(doc.activeElement === doc.body, true);
  press('Details');
  press('Layout');
  equal(doc.activeElement === doc.body, true);
  press('Details');
  press('Details', 'Enter');
  equal(at(), 'heading');
  press('Layout', ' ');
  equal(at(), 'row');
});

test('+ Block keeps the focus as it moves, and its open menu closes first', (t) => {
  const { one, inspector, popover, at } = page(t), add = one('ui-popover-trigger button');
  add.focus();
  add.setAttribute('aria-expanded', 'true');
  popover.open = true;
  openForm(inspector);
  equal(inspector.hasAttribute('data-open'), true);
  equal(popover.open, false);
  equal(at(), '+ Block');
});

test('with too little room Alt text leaves the line, and the buttons stay', (t) => {
  const { one, order, press } = page(t, { fields: picture });
  const group = one('[data-block-type]'), alt = /** @type {Element} */ (one('[name=alt]').closest('ui-field'));
  const line = ['+ Block', 'Choose image…', 'Details', 'Layout', 'Delete block'];
  deepEqual(order(), [...line.slice(0, 2), 'alt', ...line.slice(2)]);
  Object.defineProperty(group, 'scrollWidth', { get: () => alt.hasAttribute('data-form') ? 0 : 1 });
  press('Details');
  press('Details');
  deepEqual(order(), line);
});

test('a window that takes the field away from the caret opens the form', (t) => {
  const { one, inspector, narrower, at } = page(t);
  one('[name=level]').focus();
  narrower();
  equal(inspector.hasAttribute('data-open'), true);
  equal(at(), 'level');
});

test('Alt text with the caret in it is never hidden: the form opens instead', (t) => {
  const { one, inspector, editor, doc } = page(t, { fields: picture });
  const alt = /** @type {Element} */ (one('[name=alt]').closest('ui-field'));
  one('[name=alt]').focus();
  Object.defineProperty(one('[data-block-type]'), 'scrollWidth', { get: () => 1 });
  editor.dispatchEvent(new (/** @type {any} */ (doc.defaultView)).Event('bp-agility:ops'));
  equal(inspector.hasAttribute('data-open'), true);
  equal(alt.hasAttribute('data-form'), false);
});

for (const [name, label] of [['anchor', 'Link target'], ['row', 'Row']]) {
  test(`closed over a wrong ${label}, the bar says so before any answer, until it is mended`, async (t) => {
    const { doc, editor, one, press, said, inspector, at, heardOf } = page(t), answer = doc.createElement('p');
    putSaid(editor, [answer], 'answer');
    answer.textContent = 'The page is reset.';
    press('Details');
    const wrong = /** @type {Element} */ (one(`[name=${name}]`).closest('ui-field'));
    wrong.toggleAttribute('invalid', true);
    await heardOf();
    equal(said(), 'The page is reset.', 'open, the form says it itself');
    press('Details');
    await heardOf();
    ok(said().includes(`${label} not saved.`) && !said().includes('reset'));
    press(`Go to ${label}`);
    equal(inspector.hasAttribute('data-open'), true);
    equal(at(), name);
    ok(!one(`[name=${name}]`).closest('[hidden]'));
    wrong.toggleAttribute('invalid', false);
    press('Details');
    await heardOf();
    equal(said(), 'The page is reset.');
  });
}

test('a new picture without a description is said before an answer; one that never had any gives way', async (t) => {
  const { doc, editor, one, said, heardOf } = page(t, { fields: picture }), answer = doc.createElement('p');
  await heardOf();
  ok(said().includes(NO_DESCRIPTION));
  putSaid(editor, [answer], 'answer');
  const save = doc.createElement('p');
  putSaid(editor, [save], 'error');
  save.textContent = 'Draft not saved.';
  await heardOf();
  equal(said(), 'Draft not saved.', 'a save that failed goes first');
  save.textContent = '';
  answer.textContent = 'Moved down.';
  await heardOf();
  ok(said().includes(NO_DESCRIPTION));
  one('[aria-label="Use the old description"]').toggleAttribute('disabled', true);
  one('[data-slot=agility-block-errors]').textContent = ' '; // the panel is drawn again
  await heardOf();
  answer.textContent = 'Moved up.';
  await heardOf();
  equal(said(), 'Moved up.');
});

test('a photo on its way is said where the form is closed, and only there', async (t) => {
  const { one, press, said, heardOf } = page(t, { fields: picture });
  one('[data-slot=agility-picture-note]').hidden = true;
  const news = one('ui-field-description[role=status]');
  news.textContent = 'Getting “a.jpg” ready for the page…';
  news.hidden = false;
  await heardOf();
  equal(said(), news.textContent);
  press('Details');
  equal(said(), '');
});

test('why the only block is not deleted is said where the form is closed', (t) => {
  const { one, press, heard } = page(t);
  one('#agility-delete-note-1').hidden = false;
  press('Delete block');
  deepEqual(heard, ['Only block.']);
  press('Details');
  press('Delete block');
  equal(heard.length, 1, 'open, the form says it');
});
