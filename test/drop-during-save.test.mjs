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
const old = [1, 2, 4, 12], moved = [1, 3, 4, 13];

async function open(t, way = 'Space', contract = '0.2') {
  const page = initialPage();
  if (way === 'queue') {
    const { layout } = page.sections[0];
    layout.article = true;
    layout.frames.wide.places.h1.area = [1, 5, 4, 21];
    layout.frames.wide.places.p1.area = [4, 5, 7, 21];
  }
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
  const key = (key, altKey = false, type = 'keydown') => view.document.activeElement.dispatchEvent(
    new view.KeyboardEvent(type, { key, altKey, bubbles: true, cancelable: true }));
  if (way === 'pointer') drag(canvas, block());
  if (way === 'Space') { key(' '); key('ArrowRight'); await flush(); key(' '); }
  if (way === 'Alt') { key('ArrowRight', true); key('Alt', false, 'keyup'); }
  if (way === 'queue') { key('ArrowDown', true); key('ArrowRight', true); key('Alt', false, 'keyup'); }
  if (way === 'inline') {
    key('Enter');
    await quiet();
    const box = view.document.activeElement;
    assert.equal(box.value, 'Draft');
    box.value = 'Draft!';
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    key('Escape');
  }
  if (way === 'text') assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Waiting' } }));
  await flush();
  assert.equal(asked.length, contract ? 1 : 0);
  if (way === 'queue') assert.ok(asked[0].ops.some(op => op.op === 'move-block'));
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

for (const way of ['pointer', 'Space', 'Alt']) test(way + ' moves while saving', async t => {
  const { app, db, editor, asked, saved, accept, events, check, stored } = await open(t, way);
  assert.equal(asked[0].ops[0].ifRev, 'prior');
  await saved();
  assert.equal(editor.rev, 'aa');
  assert.deepEqual(area(editor.section), old);
  assert.deepEqual(events, []);
  await accept();
  assert.equal(editor.rev, 'move');
  check(moved);
  assert.deepEqual(stored(), old);
  assert.ok(app.unsaved);
  assert.deepEqual(events, [{ ops: asked[0].ops, rev: 'move' }]);
  await app.save();
  assert.equal(db.posts.length, 2);
  assert.deepEqual(stored(), moved);
  assert.equal(app.unsaved, false);
  await app.reopen();
  check(moved);
});

test('Undo and Redo take one step each after a late yes', async t => {
  const { app, editor, events, saved, accept, flush, check } = await open(t);
  await saved();
  await accept();
  check(moved);
  editor.accept = () => yes('back');
  assert.ok(app.undo());
  await flush();
  check(old);
  assert.equal(app.unsaved, false);
  editor.accept = () => yes('again');
  assert.ok(app.redo());
  await flush();
  check(moved);
  assert.ok(app.unsaved);
  assert.deepEqual(events.map(e => e.history), [undefined, 'undo', 'redo']);
});

test('two directions wait and the second builds on the first answer', async t => {
  const { editor, asked, saved, accept, flush, events, check } = await open(t, 'queue');
  const second = Promise.withResolvers();
  editor.accept = (ops, fence) => { asked.push({ ops, fence }); return second.promise; };
  await saved();
  await accept();
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1].fence, { ifRev: 'move', ifFieldRev: { title: 'move' } });
  check([4, 5, 7, 21]);
  second.resolve(yes('next'));
  await flush();
  check([4, 6, 7, 22]);
  assert.deepEqual(events.map(e => e.rev), ['move', 'next']);
});

test('a no after saving puts the block back and tells why', async t => {
  const { app, answer, saved, flush, heard, events, check, bar } = await open(t);
  await saved();
  answer.reject(new Error('No room'));
  await flush();
  check(old);
  assert.equal(app.unsaved, false);
  assert.deepEqual(events.map(e => e.message), ['No room']);
  const no = 'Could not move Paragraph “Draft”. No room';
  assert.equal(bar(), no);
  assert.ok(heard.includes(no));
});

test('a new revision before the save answers cancels the Alt move and keeps its revision', async t => {
  const { editor, saved, accept, events, check, bar, heard } = await open(t, 'Alt');
  editor.rev = 'other';
  check(old);
  await saved();
  await accept();
  assert.equal(editor.rev, 'other');
  check(old);
  assert.deepEqual(events, []);
  assert.equal(bar(), 'Could not move the block.');
  assert.equal(heard.filter(s => s.includes('Could not move')).length, 1);
});

test('reopening cannot silently take a waiting drop away', async t => {
  const { app, saved, accept, check } = await open(t);
  await saved();
  await assert.rejects(app.reopen(), /move/i);
  await accept();
  check(moved);
});

for (const how of ['doc-id', 'rev', 'fieldRevs', 'section', 'discard', 'conflict']) {
  test(how + ' cancels the drop and a following step does not hide that', async t => {
    const { app, editor, db, heard, events, saved, accept, check, bar, stored } = await open(t);
    if (how === 'conflict') {
      db.fail(412);
      await assert.rejects(saved(), { name: 'DraftConflict' });
      assert.deepEqual(editor.fieldRevs, { title: 'prior' });
      assert.ok(app.unsaved);
    } else {
      if (how === 'doc-id') editor.docId = 'other';
      await saved();
      if (how === 'rev') editor.rev = 'other';
      if (how === 'fieldRevs') editor.fieldRevs = { title: 'other' };
      if (how === 'discard') await app.reopen({ discard: true });
      if (how === 'section') editor.section = db.page.sections[0];
    }
    check(old);
    editor.accept = () => yes('following');
    assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Next' } }));
    await accept();
    check(old);
    assert.deepEqual(stored(), old);
    assert.deepEqual(events.map(e => e.rev), ['following']);
    assert.equal(bar(), 'Could not move the block.');
    assert.equal(heard.filter(s => s.includes('Could not move')).length, 1);
    assert.ok(!heard.some(s => s.startsWith('Dropped')));
  });
}

for (const contract of ['', '0.1']) test(contract || 'no accept', async t => {
  const { app, saved, accept, check, stored, events } = await open(t, 'Space', contract);
  await saved();
  if (contract) await accept();
  check(moved);
  assert.deepEqual(stored(), old);
  assert.ok(app.unsaved);
  assert.equal(events.length, 1);
  assert.equal(events[0].ops[0].op, 'place');
});

test('a waiting text step is still superseded by the save', async t => {
  const { app, editor, db, saved, accept, events, asked } = await open(t, 'text');
  assert.equal(asked[0].ops[0].op, 'patch-block');
  await saved();
  await accept();
  assert.equal(editor.section.blocks[1].text, 'Edited');
  assert.deepEqual(editor.section, db.page.sections[0]);
  assert.deepEqual(events, []);
  assert.equal(app.unsaved, false);
});

test('a step made in the error listener does not cover the late refusal', async t => {
  const { editor, saved, answer, events, flush, check, heard, bar } = await open(t);
  await saved();
  editor.accept = () => yes('next');
  editor.addEventListener('bp-agility:error', () => {
    editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Next' } });
  }, { once: true });
  answer.reject(new Error('No room'));
  await flush();
  check(old);
  assert.deepEqual(events.map(e => e.message ?? e.rev), ['No room', 'next']);
  assert.equal(bar(), 'Could not move Paragraph “Draft”. No room');
  assert.equal(heard.filter(s => s.includes('Could not move')).length, 1);
});

test('a waiting inline edit stays in the box when the save supersedes it', async t => {
  const { app, editor, saved, accept, asked, events } = await open(t, 'inline');
  assert.equal(asked[0].ops[0].op, 'patch-block');
  await saved();
  await accept();
  assert.equal(editor.querySelector('[data-slot=agility-text]').value, 'Draft!');
  assert.equal(editor.section.blocks[0].text, 'Draft');
  assert.deepEqual(events, []);
  assert.ok(app.unsaved);
});

for (const change of ['rev', 'fieldRevs', 'docId', 'dataset', 'contract', 'conflict']) {
  test('no step from blur during rollback for ' + change, async t => {
    const { editor, saved, accept, db, flush } = await open(t);
    if (change !== 'conflict') await saved();
    editor.focusBlock('h1');
    const block = view.document.activeElement, next = Promise.withResolvers(), fences = [];
    assert.equal(block.dataset.blockId, 'h1');
    editor.accept = (ops, fence) => { fences.push(fence.ifRev ?? fence); return next.promise; };
    block.addEventListener('blur', () => {
      editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Nested' } });
    }, { once: true });
    if (change === 'conflict') {
      db.fail(412);
      await assert.rejects(saved(), { name: 'DraftConflict' });
    } else if (change === 'dataset') {
      editor.setAttribute('dataset', 'other');
    } else {
      editor[change] = change === 'contract' ? '0.1' : change === 'fieldRevs' ? { title: 'other' } : 'other';
    }
    const rev = change === 'rev' ? 'other' : change === 'conflict' ? 'prior' : 'aa';
    assert.equal(editor.rev, rev);
    next.resolve(yes('nested'));
    await flush();
    assert.deepEqual({ fences, rev: editor.rev, text: editor.section.blocks[1].text },
      { fences: [], rev, text: 'Edited' });
    await accept();
    assert.equal(editor.rev, rev);
  });
}

test('a refused move leaves no old field revisions beside the saved revision', async t => {
  const { editor, saved, answer, flush } = await open(t);
  await saved();
  answer.reject(new Error('No room'));
  await flush();
  assert.equal(editor.rev, 'aa');
  assert.deepEqual(editor.fieldRevs, {});
});

test('a host checking field revisions accepts the next edit after a late no', async t => {
  const { editor, saved, answer, flush, events } = await open(t);
  await saved();
  answer.reject(new Error('No room'));
  await flush();
  const fences = [];
  editor.accept = (ops, fence) => {
    fences.push(fence);
    if ('title' in fence.ifFieldRev && fence.ifFieldRev.title !== 'aa')
      return Promise.reject(new Error('field_revision_conflict'));
    return yes('next');
  };
  assert.ok(editor.apply({ op: 'patch-block', id: 'p1', patch: { text: 'Next' } }));
  await flush();
  assert.equal(editor.section.blocks[1].text, 'Next', events.at(-1)?.message);
  assert.deepEqual(fences, [{ ifRev: 'aa', ifFieldRev: {} }]);
  assert.deepEqual(editor.fieldRevs, { title: 'next' });
});
