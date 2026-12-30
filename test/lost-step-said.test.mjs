import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { quiet, view } from '../test-support/held-saves.mjs';
import { initialPage, service } from '../test-support/field-flow-service.mjs';

function drag(canvas, block) {
  Object.assign(canvas.style, { gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px '.repeat(8),
    columnGap: '10px', rowGap: '10px', border: '0px solid' });
  let held;
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: n => { held = n; },
    hasPointerCapture: n => held === n, releasePointerCapture: () => { held = null; } });
  block.getBoundingClientRect = () => ({ left: 40, top: 0, width: 390, height: 110 });
  const send = (target, type, x) => target.dispatchEvent(Object.assign(new view.Event(type,
    { bubbles: true, cancelable: true }), { isPrimary: true, button: 0, pointerId: 7, clientX: x, clientY: 55 }));
  send(block, 'pointerdown', 100);
  send(canvas, 'pointermove', 140);
  send(canvas, 'pointerup', 140);
}

const yes = rev => ({ rev, field_revs: { title: rev } });
const area = section => section.layout.frames.wide.places.h1.area;
const old = [1, 2, 4, 12];

async function open(t, way = 'Space', contract = '0.2') {
  const page = initialPage();
  const db = service(page), sent = Promise.withResolvers(), save = Promise.withResolvers();
  const answer = Promise.withResolvers();
  const root = view.document.createElement('main');
  view.document.body.replaceChildren(root);
  const app = await mountAgilityEditor(root, { barkpark: { ...db.options, async request(url, init) {
    if (init.method === 'POST') { sent.resolve(); await save.promise; }
    return db.options.request(url, init);
  } } });
  t.after(() => app.destroy());
  app.setViewport('wide');
  const { editor } = app;
  if (contract) editor.contract = contract;
  if (contract) editor.accept = () => yes('prior');
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Edited' } }));
  await quiet();
  assert.ok(app.dirty);
  const saving = app.save();
  await sent.promise;
  const asked = [], heard = [], events = [];
  if (contract) editor.accept = (ops, fence) => {
    asked.push({ ops, fence });
    if (way !== 'pointer') return answer.promise;
    // A host thenable calls back twice, with two different revisions.
    return { then(done, fail) { answer.promise.then(value => { done(value); done(yes('duplicate')); }, fail); } };
  };
  for (const name of ['ops', 'error']) editor.addEventListener('bp-agility:' + name, e => events.push(e.detail));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 3; i++) { await quiet(); t.mock.timers.tick(150); } await quiet(); };
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const block = () => canvas.querySelector('[data-block-id=h1]');
  editor.focusBlock('h1');
  block().focus();
  await flush();
  const watch = new view.MutationObserver(changes => {
    for (const { target, addedNodes } of changes) {
      if (!['agility-status', 'agility-said-aloud'].includes(target.dataset?.slot)) continue;
      for (const n of addedNodes) if (n.textContent) heard.push(n.textContent);
    }
  });
  watch.observe(editor, { childList: true, subtree: true });
  t.after(() => watch.disconnect());
  const key = (key, altKey = false, type = 'keydown', shiftKey = false) => view.document.activeElement.dispatchEvent(
    new view.KeyboardEvent(type, { key, altKey, shiftKey, bubbles: true, cancelable: true }));
  if (way === 'Undo') app.undo();
  if (way === 'pointer') drag(canvas, block());
  if (way === 'size') { key(' '); key('ArrowRight', false, 'keydown', true); await flush(); key(' '); }
  if (way === 'Space') { key(' '); key('ArrowRight'); await flush(); key(' '); }
  if (way === 'Alt') { key('ArrowRight', true); key('Alt', false, 'keyup'); }
  if (way === 'inline') {
    key('Enter');
    await quiet();
    const box = view.document.activeElement;
    assert.equal(box.value, 'Draft');
    box.value = 'Draft!';
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    key('Escape');
  }
  if (way === 'quote') assert.ok(editor.apply({ op: 'insert-after', afterId: 'p1',
    block: { id: 'q', type: 'quote', text: 'Words' } }, 'Insert Quote', 'q'));
  if (way === 'text') assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Waiting' } }));
  await flush();
  assert.equal(asked.length, contract ? 1 : 0);
  assert.equal(db.posts.length, 0);
  assert.ok(app.unsaved);
  const stored = () => area(db.page.sections[0]);
  function check(expected) {
    assert.deepEqual(area(editor.section), expected);
    assert.equal(block().dataset.area, expected.join());
  }
  async function saved() { save.resolve(); await saving; await flush(); }
  async function accept() { answer.resolve(yes('move')); await flush(); }
  const bar = () => [...editor.querySelector('[data-slot=agility-said-line]').children]
    .filter(line => !line.hidden).map(line => line.firstElementChild.textContent).join(' ');
  return { app, db, editor, answer, asked, events, heard, bar, saved, accept, flush, check, stored };
}

const other = () => {
  const text = JSON.stringify(initialPage().sections[0]);
  assert.ok(text.includes('"Draft"'));
  return JSON.parse(text.replaceAll('"Draft"', '"Replacement"'));
};
const isOther = editor => JSON.stringify(editor.section).includes('"Replacement"');

const LOST = /saved before your last change was accepted\. Make the change again/;

for (const way of ['pointer', 'Space', 'Alt', 'size', 'text', 'quote']) test(way + ': a step the save drops is told of', async t => {
  const { app, editor, saved, accept, bar, heard, check, stored } = await open(t, way);
  heard.length = 0;
  await saved();
  assert.match(bar(), LOST);
  assert.equal(heard.filter(text => LOST.test(text)).length, 1);
  check(old);
  assert.equal(app.unsaved, false);
  await accept();
  check(old);
  assert.deepEqual(stored(), old);
  assert.match(bar(), LOST);
});

test('a waiting Undo that the save drops is told of', async t => {
  const { editor, saved, bar } = await open(t, 'Undo');
  await saved();
  assert.match(bar(), LOST);
  assert.equal(editor.section.blocks.find(block => block.id === 'p1').text, 'Edited');
});

test('the next step that is taken ends it', async t => {
  const { editor, saved, bar, flush } = await open(t);
  await saved();
  editor.accept = () => yes('next');
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'New' } }));
  await flush();
  assert.equal(editor.rev, 'next');
  assert.doesNotMatch(bar(), LOST);
});

test('it stands beside words that found no place', async t => {
  const { sayWords } = await import('../src/element/key-note.js');
  const { editor, saved, bar, flush } = await open(t);
  sayWords(editor.querySelector('[data-slot=agility-canvas]'), 'Not written: “abc”.');
  await flush();
  await saved();
  assert.match(bar(), LOST);
  assert.match(bar(), /Not written: “abc”/);
});

test('another page takes it away', async t => {
  const { editor, saved, bar, flush } = await open(t);
  await saved();
  assert.match(bar(), LOST);
  editor.section = other();
  await flush();
  assert.ok(isOther(editor));
  assert.doesNotMatch(bar(), LOST);
});

test('a page put in before the save ends has lost nothing', async t => {
  const { editor, saved, bar, heard } = await open(t);
  editor.section = other();
  await saved();
  assert.doesNotMatch(bar() + heard.join(), LOST);
});

for (const answered of ['yes', 'no']) test(`nothing is lost when the app says ${answered} first`, async t => {
  const { answer, accept, saved, bar, heard, flush } = await open(t);
  if (answered === 'yes') await accept(); else { answer.reject(Error('No room')); await flush(); }
  await saved();
  assert.doesNotMatch(bar() + heard.join(), LOST);
});

test('an open text says itself that it was not taken', async t => {
  const { saved, bar, heard } = await open(t, 'inline');
  await saved();
  assert.doesNotMatch(bar() + heard.join(), LOST);
  assert.equal(view.document.activeElement.value, 'Draft!');
});

for (const contract of ['', '0.1']) test(`no word of it with ${contract || 'no accept'}`, async t => {
  const { saved, bar, heard } = await open(t, 'Space', contract);
  await saved();
  assert.doesNotMatch(bar() + heard.join(), LOST);
});

test('focus stays in the chosen block where it was', async t => {
  const { editor, saved, bar } = await open(t, 'text');
  editor.select(['h1', 'p1']);
  editor.querySelector('[data-block-id=p1]').focus();
  await saved();
  assert.match(bar(), LOST);
  assert.deepEqual(editor.selected, ['h1', 'p1']);
  assert.equal(view.document.activeElement.dataset.blockId, 'p1');
});

test('another document takes it away', async t => {
  const { editor, saved, bar, flush } = await open(t);
  await saved();
  editor.docId = 'other';
  await flush();
  assert.doesNotMatch(bar(), LOST);
});

test('a page that cannot be drawn is saved all the same', async t => {
  const { app, editor, saved, bar } = await open(t, 'text');
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), told = [], had = globalThis.reportError;
  t.after(() => { globalThis.reportError = had; });
  globalThis.reportError = error => told.push(error.message);
  canvas.append = () => {
    Reflect.deleteProperty(canvas, 'append');
    throw Error('not drawn');
  };
  await saved();
  assert.deepEqual(told, ['not drawn']);
  assert.equal(app.unsaved, false);
  assert.match(bar(), LOST);
  assert.match(bar(), /What you see here may be out of date/);
});
