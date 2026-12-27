// Agility's own editor, panel, history and save queue. The store holds each request until the test answers it.
import { deepEqual, equal, ok, doesNotMatch } from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
const frame = async () => { await quiet(); await new Promise(done => view.requestAnimationFrame(done)); };
const list = () => ({ type: 'list', task: true, items: [
  { text: 'Check weather', checked: true }, { text: 'Pack water', checked: false }, 'Take map',
] });
const panel = () => doc.querySelector('[data-slot=agility-block-inspector]');
const item = () => doc.querySelector('[data-block-id=h1] li:nth-child(2) > div');
const step = () => !doc.querySelector('ui-button[aria-label=Undo]').hasAttribute('disabled');

async function page(t, block = list(), name = 'list-item') {
  const section = initialPage().sections[0];
  section.blocks[0] = { id: 'h1', ...block };
  const me = await own(t, [{ id: 'block-inspector', mount: mountBlockInspector }], { section });
  const { editor } = me;
  editor.focusBlock('h1');
  await frame();
  const boxes = [...panel().querySelectorAll(`[name="${name}"]`)].filter(input => !input.closest('[hidden]'));
  const input = boxes[name === 'list-item' ? 1 : 0];
  input.focus();
  const enter = value => {
    input.value = value;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
  };
  const root = () => editor.querySelector('[data-block-id=h1]');
  const press = label => panel().querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
  return { ...me, root, input, enter, press };
}

test('Item 2 follows every letter without a step, a save, a check, an announcement or a move', async t => {
  const { input, enter, root, editor, waiting, stored, warns } = await page(t);
  const before = editor.section, node = root(), second = item(), other = editor.querySelector('[data-block-id=p1]');
  const name = node.getAttribute('aria-label'), description = node.getAttribute('aria-description');
  const proof = doc.getElementById('proof-state').textContent;
  const sheet = doc.querySelector('.inspector');
  sheet.scrollTop = 17;
  doc.documentElement.scrollTop = 90;
  const touched = [];
  const changes = new view.MutationObserver(records => touched.push(...records));
  changes.observe(other, { attributes: true, childList: true, characterData: true, subtree: true });
  const live = '[role=status], [role=alert], [aria-live=polite], [aria-live=assertive]';
  const heard = () => [...editor.querySelectorAll(live)].map(line => line.textContent);
  const initially = heard();
  let operations = 0;
  editor.addEventListener('bp-agility:ops', () => operations++);
  for (const value of ['Pack b', 'Pack bo', 'Pack bot', 'Pack botle']) {
    enter(value);
    input.setSelectionRange(1, 4, 'backward');
    await frame();
    equal(item(), second);
    equal(item().textContent, '☐ ' + value);
    equal(node.querySelector('li > div').textContent, '☑ Check weather');
    equal(root(), node);
    equal(node.getAttribute('aria-label'), name);
    equal(node.getAttribute('aria-description'), description);
    equal(second.closest(live), null);
    deepEqual(heard(), initially);
    equal(editor.querySelector('[data-block-id=p1]'), other);
    equal(touched.length, 0);
    equal(doc.activeElement, input);
    deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [1, 4, 'backward']);
    deepEqual([sheet.scrollTop, doc.documentElement.scrollTop, editor.selected], [17, 90, ['h1']]);
    deepEqual(editor.section, before);
    deepEqual(stored(), before);
    deepEqual([operations, waiting(), step(), warns()], [0, 0, false, true]);
    equal(doc.getElementById('proof-state').textContent, proof);
    doesNotMatch(doc.getElementById('draft-error').textContent, /Saved/);
  }
  changes.disconnect();
  enter('Pack water');
  await frame();
  equal(item(), second);
  equal(item().textContent, '☐ Pack water');
  equal(waiting(), 0);
});

for (const way of ['Apply', 'Enter', 'Tab', 'Escape']) {
  test(way + ' finishes the picture as one step, even with another letter due next frame', async t => {
    const me = await page(t), before = me.editor.section;
    me.enter('Pack botle');
    await frame();
    equal(item().textContent, '☐ Pack botle');
    me.enter('Pack bottle');
    if (way === 'Apply') me.press(way);
    else if (way === 'Tab') panel().querySelector('[name=list-item]').focus();
    else await me.key(way);
    await frame();
    equal(item().textContent, '☐ Pack bottle');
    equal(me.editor.section.blocks[0].items[1].text, 'Pack bottle');
    deepEqual([me.waiting(), step()], [1, true]);
    me.undo();
    await frame();
    deepEqual(me.editor.section, before);
    equal(item().textContent, '☐ Pack water');
    equal(step(), false);
    await me.settle();
  });
}

test('an earlier save ends and the canvas is redrawn under a composed letter', async t => {
  const me = await page(t);
  me.enter('Pack juice');
  await me.key('Escape');
  equal(me.waiting(), 1);
  me.input.focus();
  me.input.dispatchEvent(new view.CompositionEvent('compositionstart', { bubbles: true }));
  me.enter('Pack 水');
  await frame();
  equal(item().textContent, '☐ Pack 水');
  await me.key('Enter', { isComposing: true });
  await me.answer();
  const old = me.root();
  me.editor.values = { title: 'Another title' };
  await frame();
  ok(old !== me.root());
  equal(doc.activeElement, me.input);
  equal(item().textContent, '☐ Pack 水');
  equal(me.stored().blocks[0].items[1].text, 'Pack juice');
  equal(me.editor.section.blocks[0].items[1].text, 'Pack juice');
  equal(me.waiting(), 0);
  doesNotMatch(doc.getElementById('draft-error').textContent, /Saved/);
  me.input.dispatchEvent(new view.CompositionEvent('compositionend', { bubbles: true }));
  me.enter('Pack juice');
  await frame();
  equal(item().textContent, '☐ Pack juice');
});

test('a blank item goes as on Apply, and the next row takes its number', async t => {
  const me = await page(t);
  const old = me.root().firstElementChild;
  me.enter('');
  await frame();
  equal(me.root().querySelectorAll('li').length, 2);
  equal(item().textContent, '☐ Take map');
  equal(me.editor.section.blocks[0].items.length, 3);
  me.enter('Pack water');
  await frame();
  equal(me.root().firstElementChild, old);
  me.enter('');
  await me.key('Escape');
  equal(me.editor.section.blocks[0].items.length, 2);
  me.undo();
  await frame();
  equal(item().textContent, '☐ Pack water');
  await me.settle();
});

test('the first letter of a new row draws it, with no empty row or extra step', async t => {
  const me = await page(t);
  me.press('Add item');
  const added = doc.activeElement;
  equal(added.getAttribute('name'), 'list-item');
  equal(me.root().querySelectorAll('li').length, 3);
  added.value = 'R';
  added.dispatchEvent(new view.Event('input', { bubbles: true }));
  await frame();
  equal(me.root().querySelector('li:last-child').textContent, '☐ R');
  equal(me.waiting(), 0);
  added.value = '';
  added.dispatchEvent(new view.Event('input', { bubbles: true }));
  await frame();
  equal(me.root().querySelectorAll('li').length, 3);
  equal(step(), false);
});

test('Undo before the frame takes back the field once. Redo brings the finished words', async t => {
  const me = await page(t);
  me.enter('Pack b');
  await frame();
  equal(item().textContent, '☐ Pack b');
  me.enter('Pack bottle');
  me.undo();
  await frame();
  equal(item().textContent, '☐ Pack water');
  equal(step(), false);
  me.redo();
  await frame();
  equal(item().textContent, '☐ Pack bottle');
  await me.settle();
  equal(me.stored().blocks[0].items[1].text, 'Pack bottle');
});
