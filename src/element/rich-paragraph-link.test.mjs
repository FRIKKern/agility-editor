// Ctrl+K on selected words: the link field, its answers, and the text box that stays open behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage, writer } from '../../test-support/paper-editor.mjs';
import { linkFieldPlace } from '../chrome/link-field.js';
import { portableParagraph } from '../model/paragraph-runs.js';

const page = await paperPage(), { window, document } = page;
const { surface, settle, key, select, type } = writer(page);
await page.answer();
const HREF = 'https://example.org/lamp';
const LINKED = { content: portableParagraph([{ text: 'A ' }, { text: 'lamp', href: HREF }, { text: ' here' }]) };

async function mount(t, words) {
  const el = /** @type {any} */ (document.createElement('bp-agility')), section = startPage();
  const p1 = section.blocks.find((block) => block.id === 'p1');
  delete p1.text;
  Object.assign(p1, typeof words === 'string' ? { text: words } : words);
  document.querySelector('main').append(el);
  t.after(() => el.remove());
  el.section = section;
  const start = structuredClone(el.section);
  el.focusBlock('p1');
  await key('Enter');
  const field = () => el.querySelector('[role="dialog"]'), input = () => field().querySelector('input');
  const press = async (label) => {
    field().querySelector(`ui-button[aria-label="${label}"] [data-slot="button"]`).click();
    await settle();
  };
  const write = async (value) => {
    input().value = value;
    input().dispatchEvent(new window.Event('input', { bubbles: true }));
    await settle();
  };
  const runs = () => {
    const { text, content } = el.section.blocks.find((b) => b.id === 'p1');
    return text ?? content.blocks[0].content.map((run) => [run.text, ...run.marks.map((m) => m.href ?? m.type)]);
  };
  const buttons = () => [...field().querySelectorAll('ui-button')].map((b) => b.getAttribute('aria-label'));
  const error = () => {
    const e = field().querySelector('[data-slot=field-error]');
    return e.hidden ? '' : e.textContent;
  };
  const open = async () => { await key('k', { ctrlKey: true }); assert.ok(field(), 'the link field is open'); };
  return { el, start, field, input, press, write, runs, buttons, error, open };
}

test('Ctrl+K links the selected words, the caret goes after them, and it is one step', async (t) => {
  const { el, start, field, input, write, runs, buttons, open } = await mount(t, 'A lamp here');
  await select(2, 6);
  await open();
  assert.deepEqual([document.activeElement, input().value, buttons()], [input(), '', ['Add link', 'Cancel']]);
  assert.ok(!input().hasAttribute('type'), 'the browser\'s own address check stays out');
  assert.deepEqual(el.section, start, 'the text box is still open');
  await write(HREF);
  await key('Enter');
  assert.equal(field(), null);
  assert.equal(document.activeElement, surface());
  assert.equal(document.getSelection().toString(), '', 'the next keystroke replaces nothing');
  assert.ok(el.querySelector('bp-paper-canvas').state().selection.empty, 'nor in the editor\'s own mind');
  await key('Escape');
  assert.deepEqual(runs(), [['A '], ['lamp', HREF], [' here']]);
  assert.ok(el.undo());
  assert.deepEqual(el.section, start);
  assert.equal(el.undo(), false);
});

test('Escape and Cancel close only the field, with the words selected again', async (t) => {
  const { el, start, field, press, write, open } = await mount(t, LINKED);
  for (const leave of [() => key('Escape'), () => press('Cancel')]) {
    await select(2, 6);
    await open();
    await write('https://example.org/other');
    await leave();
    assert.equal(field(), null);
    assert.equal(document.activeElement, surface());
    assert.equal(document.getSelection().toString(), 'lamp');
  }
  await key('Escape');
  assert.equal(surface(), null, 'the next Escape ends the text');
  assert.deepEqual(el.section, start);
});

test('a press outside closes the field, on the page without moving the selection', async (t) => {
  const { el, field, open } = await mount(t, 'A lamp here');
  await select(2, 6);
  await open();
  const press = new window.Event('pointerdown', { bubbles: true, cancelable: true });
  el.querySelector('[data-block-id="h1"]').dispatchEvent(press);
  await settle();
  assert.equal(field(), null);
  assert.ok(press.defaultPrevented);
  assert.equal(document.getSelection().toString(), 'lamp');
  assert.ok(surface(), 'the text is still open');
});

test('an existing link opens with its address, from the caret alone too, and is changed or removed', async (t) => {
  const { field, input, press, write, runs, buttons, open } = await mount(t, LINKED);
  await select(4);
  await open();
  assert.equal(input().value, HREF);
  assert.equal(field().getAttribute('aria-label'), 'Edit link');
  assert.deepEqual(buttons(), ['Save link', 'Cancel', 'Remove link']);
  await write('#intro');
  await press('Save link');
  await select(4);
  await open();
  assert.equal(input().value, '#intro');
  await press('Remove link');
  await key('Escape');
  assert.equal(runs(), 'A lamp here');
});

test('a wrong address gets the answer the panel gives, in the field\'s own error, until the next key', async (t) => {
  const { el, start, field, input, press, write, error, open } = await mount(t, 'A lamp here');
  await select(2, 6);
  await open();
  await press('Add link');
  assert.equal(error(), 'Link address cannot be empty.');
  const said = field().querySelector('[data-slot=field-error]');
  assert.equal(said.getAttribute('role'), 'alert');
  assert.equal(input().getAttribute('aria-describedby'), said.id);
  assert.equal(input().getAttribute('aria-invalid'), 'true');
  await write('w');
  assert.deepEqual([error(), input().hasAttribute('aria-invalid')], ['', false]);
  /** @type {[string, RegExp][]} */ const wrong = [['www.example', /Add https:/],
    ['example lamp', /Start the address with/], ['https://exam ple.org', /spaces or typing mistakes/],
    ['javascript:alert(1)', /Start the address with/]];
  for (const [value, words] of wrong) {
    await write(value);
    assert.equal(error(), '', 'nothing is said while typing');
    await key('Enter');
    assert.match(error(), words);
  }
  await key('Escape');
  await key('Escape');
  assert.deepEqual(el.section, start);
});

test('addresses Agility takes are taken: a page, a place on this page, mail and phone', async (t) => {
  for (const href of ['/map', '#intro', 'mailto:post@example.org', 'tel:+4712345678']) {
    const { el, write, runs, open } = await mount(t, 'A lamp here');
    await select(2, 6);
    await open();
    await write(href);
    await key('Enter');
    await key('Escape');
    assert.deepEqual(runs(), [['A '], ['lamp', href], [' here']]);
    el.remove();
  }
});

test('focus going elsewhere saves the open text and closes the field without its address', async (t) => {
  const { field, write, runs, open } = await mount(t, 'A lamp here');
  await type('!');
  await select(2, 6);
  await open();
  await write(HREF);
  const other = document.querySelector('main');
  other.tabIndex = -1;
  other.focus();
  await settle();
  assert.deepEqual([field(), surface(), runs()], [null, null, 'A lamp here!']);
});

test('the page hears a change in the field as open, unsaved words, and a cancelled field leaves none', async (t) => {
  const { el, field, write, open } = await mount(t, 'A lamp here'), heard = [];
  el.addEventListener('input', (ev) => heard.push(ev.target.closest('[data-slot="agility-text"]')), true);
  await select(2, 6);
  await open();
  await write('h');
  assert.deepEqual(heard, [field()]);
  await key('Escape');
  assert.ok(!heard[0].isConnected);
});

test('nothing to link opens nothing, and a narrow window says what to do instead', async (t) => {
  const { el, field } = await mount(t, 'A lamp here'), said = () => el.parentElement.querySelector(
    '[data-slot="agility-key-note"]').textContent;
  await select(1);
  await key('k', { ctrlKey: true });
  assert.equal(field(), null);
  assert.match(said(), /Select the words to link first/);
  const wide = window.innerWidth;
  t.after(() => { window.innerWidth = wide; });
  window.innerWidth = 390;
  await select(2, 6);
  await key('k', { ctrlKey: true });
  assert.equal(field(), null);
  assert.match(said(), /Edit paragraph, below the page/);
  assert.equal(document.getSelection().toString(), 'lamp');
});

test('the field goes under the words, or over them, never on them, inside the window and the text line', () => {
  const column = { left: 300, right: 900, top: 100, bottom: 160 }, field = { width: 420, height: 150 };
  const room = { width: 1440, floor: 900 };
  const line = (top, left, right) => ({ top, bottom: top + 24, left, right });
  assert.deepEqual(linkFieldPlace([line(100, 320, 380)], column, field, room), { left: 320, top: 132 });
  assert.equal(linkFieldPlace([line(100, 850, 890)], column, field, room).left, 480, 'ends with the line');
  const low = [line(560, 700, 890), line(590, 300, 420)];
  assert.deepEqual(linkFieldPlace(low, column, field, { width: 1440, floor: 700 }), { left: 480, top: 402 });
  const thin = linkFieldPlace([line(100, 600, 630)], { ...column, right: 640 }, field, { width: 660, floor: 900 });
  assert.equal(thin.left + field.width, 644);
});
