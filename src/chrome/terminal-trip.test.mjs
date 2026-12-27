import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { holdForm } from '../canvas/open-form.js';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { createShortcutSheet } from './shortcut-sheet.js';
import { mountSurfaceSwitch } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const list = { id: 'kit', type: 'list', task: true, items: ['Tent', 'Pack bottl', 'Map'] };
const intro = { id: 'intro', type: 'paragraph', text: 'The trail' };
const last = { id: 'last', type: 'paragraph', text: 'Time to leave' };
const chord = { ctrlKey: true, shiftKey: true };

/** The actual switch and panel. Stand in for the editor's focus and write hooks, and the sheet's list fields.
 * @param {import('node:test').TestContext} t */
function setup(t) {
  const win = new JSDOM('<nav></nav><main><aside></aside><article><div data-slot="agility-canvas"></div>'
    + '</article><section id="fields"></section></main>'
    + '<template><ui-input><input data-slot="input"></ui-input>'
    + '<ui-textarea aria-label="Text"><textarea data-slot="textarea"></textarea></ui-textarea></template>').window;
  t.after(() => win.close());
  const doc = win.document;
  const q = selector => doc.querySelector(selector);
  const field = tag => q('template').content.querySelector(tag).cloneNode(true);
  const editor = q('article'), canvas = q('article div'), fields = q('#fields');
  const active = () => doc.activeElement;
  const frame = () => q('#tui-preview pre');
  const block = id => [...canvas.children].find(node => node.dataset.blockId === id);
  let page = 1;
  editor[STANDALONE_HISTORY] = () => ({ page });
  editor.selected = ['kit'];
  editor.focusBlock = id => {
    if (!block(id)) return false;
    editor.selected = [id];
    block(id).focus();
    return true;
  };
  canvas.write = id => {
    const text = editor.section.blocks.find(b => b.id === id)?.text;
    if (!text) return false;
    const box = field('textarea');
    box.dataset.slot = 'agility-text';
    box.value = text;
    block(id).append(box);
    box.focus();
    return true;
  };
  const { sync, previews } = mountSurfaceSwitch(q('nav'), q('aside'), editor, null, fields);
  function draw(blocks) {
    editor.section = { id: 'guide', type: 'section', blocks };
    canvas.replaceChildren();
    fields.replaceChildren();
    for (const b of blocks) {
      const node = doc.createElement('div');
      Object.assign(node.dataset, { slot: 'agility-block', blockId: b.id });
      node.tabIndex = 0;
      canvas.append(node);
      for (const value of b.items ?? []) {
        fields.append(Object.assign(field('input'), { name: 'list-item', value }));
      }
    }
    sync(editor.section, undefined);
  }
  draw([intro, list, last]);
  const box = fields.children[1];
  box.focus();
  box.setSelectionRange(8, 8);
  Object.defineProperty(win, 'scrollY', { value: 712, writable: true });
  win.scrollTo = ({ top, behavior }) => { equal(behavior, 'instant'); win.scrollY = top; };
  fields.scrollTop = 61;
  const key = (name, extra = {}) => !active().dispatchEvent(new win.KeyboardEvent('keydown',
    { bubbles: true, cancelable: true, key: name, ...extra }));
  const go = () => key('F8', chord);
  const back = () => key('Escape');
  const pick = async (value) => {
    const control = q('nav ui-segmented-control');
    control.dispatchEvent(new win.CustomEvent('valuechange', { detail: { value } }));
    await Promise.resolve();
  };
  return { win, box, editor, fields, q, active, frame, draw, block, go, back, key, pick, region: previews.tui.region,
    replace: () => { page++; } };
}

test('the switch passes the selected block to the saved picture, including after another save', async t => {
  const a = setup(t);
  await a.pick('tui');
  equal(a.frame().dataset.focusBlock, 'kit');
  a.draw([last, intro, list]);
  equal(a.frame().dataset.focusBlock, 'kit');
  match(a.frame().textContent, /☐ Pack bottl/);
});

test('keyboard entry focuses the rendered block and describes the item, keys and way back', t => {
  const a = setup(t);
  const sheet = createShortcutSheet(a.win.document);
  match(sheet.root.textContent, /Ctrl\+Shift\+F8/);
  ok(a.go());
  equal(a.active(), a.frame());
  const description = a.frame().getAttribute('aria-describedby').split(' ')
    .map(id => a.win.document.getElementById(id).textContent).join(' ');
  match(description, /Block 2 of 3, item 2.*Esc.*Web/);
  equal(a.q('[aria-controls=tui-preview]').getAttribute('aria-keyshortcuts'), 'Control+Shift+F8');
});

test('Escape restores the unfinished word and both scroll positions without changing the page', async t => {
  const a = setup(t);
  const before = structuredClone(a.editor.section);
  await a.pick('tui');
  a.frame().focus();
  a.fields.scrollTop = 0;
  a.win.scrollY = 0;
  ok(a.back());
  equal(a.region.hidden, true);
  equal(a.active(), a.box);
  deepEqual([a.win.scrollY, a.fields.scrollTop, a.box.selectionStart, a.box.selectionEnd], [712, 61, 8, 8]);
  deepEqual(a.editor.section, before);
  a.box.setRangeText('X');
  equal(a.box.value, 'Pack botXtl');
});

test('the shortcut on the switch, with Terminal already open, keeps the place that was left', t => {
  const a = setup(t);
  ok(a.go());
  const radio = a.q('[aria-controls=tui-preview]');
  radio.tabIndex = 0;
  radio.focus();
  ok(a.go());
  equal(a.active(), a.frame());
  ok(a.back());
  equal(a.active(), a.box);
  equal(a.box.selectionStart, 8);
});

test('the same selection follows its words when the block moves and a prefix is added', t => {
  const a = setup(t);
  a.box.setSelectionRange(5, 10, 'backward');
  ok(a.go());
  a.draw([last, intro, { ...list, items: ['Tent', 'Now Pack bottl', 'Map'] }]);
  ok(a.back());
  const box = a.active();
  equal(box, a.fields.children[1]);
  deepEqual([box.selectionStart, box.selectionEnd, box.selectionDirection], [9, 14, 'backward']);
});

test('a changed selection cannot overwrite someone else’s words', t => {
  const a = setup(t);
  a.box.setSelectionRange(5, 10);
  ok(a.go());
  a.draw([intro, { ...list, items: ['Tent', 'Pack food', 'Map'] }, last]);
  ok(a.back());
  equal(a.active().value, 'Pack food');
  equal(a.active().selectionStart, a.active().selectionEnd);
});

test('a removed target leaves its nearest surviving predecessor focused without opening text', t => {
  const a = setup(t);
  ok(a.go());
  const now = [last, intro];
  a.draw(now);
  equal(a.frame().dataset.focusBlock, 'intro');
  ok(a.back());
  equal(a.active(), a.block('intro'));
  equal(a.q('textarea'), null);
  deepEqual(a.editor.section.blocks, now);
});

test('stepping leaves Web alone until return, then starts the destination at zero', async t => {
  const a = setup(t);
  await a.pick('tui');
  a.frame().focus();
  if (a.frame().dataset.focusBlock === 'intro') ok(a.key('ArrowDown'));
  ok(a.key('ArrowDown'));
  equal(a.frame().dataset.focusBlock, 'last');
  deepEqual(a.editor.selected, ['kit']);
  a.draw([last, intro, list]);
  ok(a.back());
  deepEqual(a.editor.selected, ['last']);
  equal(a.active().value, last.text);
  deepEqual([a.active().selectionStart, a.active().selectionEnd], [0, 0]);
});

test('both directions of Tab leave even in the middle of the frame', async t => {
  const a = setup(t);
  await a.pick('tui');
  a.frame().focus();
  equal(a.key('Tab'), false);
  equal(a.key('Tab', { shiftKey: true }), false);
  equal(a.frame().dataset.focusBlock, 'kit');
});

test('the shortcut tries the open form once and honours refusal', async t => {
  const a = setup(t);
  let calls = 0;
  holdForm(a.editor, { form: a.box, id: 'kit', end: () => { calls++; return false; },
    put() {}, into: () => false, holds: () => true, words: () => ['Draft', ''], first() {} });
  ok(a.go());
  equal(calls, 1);
  equal(a.region.hidden, true);
  equal(a.active(), a.box);
  await a.pick('tui');
  equal(calls, 2);
  equal(a.region.hidden, true);
  equal(a.box.value, 'Pack bottl');
});

test('composition and an inner dismissal keep the visit open until a plain Escape', t => {
  const a = setup(t);
  equal(a.key('F8', { ...chord, isComposing: true }), false);
  equal(a.region.hidden, true);
  ok(a.go());
  equal(a.key('Escape', { isComposing: true }), false);
  equal(a.key('Escape', { keyCode: 229 }), false);
  a.frame().dispatchEvent(new a.win.Event('compositionstart', { bubbles: true }));
  equal(a.back(), false);
  a.frame().dispatchEvent(new a.win.Event('compositionend', { bubbles: true }));
  a.frame().addEventListener('keydown', event => event.preventDefault(), { once: true });
  a.back();
  equal(a.region.hidden, false);
  a.frame().setAttribute('aria-expanded', 'true');
  equal(a.back(), false);
  a.frame().removeAttribute('aria-expanded');
  ok(a.back());
  equal(a.active(), a.box);
});

test('a replacement page never inherits the old selection, even with identical block ids', t => {
  const a = setup(t);
  ok(a.go());
  a.replace();
  a.draw([intro, list, last]);
  ok(a.back());
  equal(a.active(), a.block('intro'));
  equal(a.win.scrollY, 0);
});

test('the pointer captures the selection before the switch takes focus, and Web restores it', async t => {
  const a = setup(t);
  a.box.setSelectionRange(1, 4, 'backward');
  const radio = a.q('[aria-controls=tui-preview]');
  radio.dispatchEvent(new a.win.Event('pointerdown', { bubbles: true }));
  radio.tabIndex = 0;
  radio.focus();
  await a.pick('tui');
  radio.click();
  await Promise.resolve();
  equal(a.active(), a.frame());
  await a.pick('web');
  a.q('[aria-controls=agility-canvas]').click();
  await Promise.resolve();
  equal(a.active(), a.box);
  deepEqual([a.box.selectionStart, a.box.selectionEnd, a.box.selectionDirection], [1, 4, 'backward']);
});

test('a save can remove the stepped-to block before Escape', t => {
  const a = setup(t);
  ok(a.go());
  ok(a.key('ArrowDown'));
  a.draw([intro, list]);
  equal(a.frame().dataset.focusBlock, 'kit');
  ok(a.back());
  equal(a.active(), a.block('kit'));
});

test('Escape has its own route from a frame opened without the shortcut', async t => {
  const a = setup(t);
  await a.pick('tui');
  a.frame().focus();
  ok(a.back());
  equal(a.region.hidden, true);
  equal(a.active(), a.box);
});

test('if the whole picture disappears the heading still accepts Escape', t => {
  const a = setup(t);
  ok(a.go());
  a.draw([]);
  equal(a.active(), a.q('#tui-preview-heading'));
  ok(a.back());
  equal(a.region.hidden, true);
});
