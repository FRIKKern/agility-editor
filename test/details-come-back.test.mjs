// An app that is asked about each step (`accept`) and answers later. A new field is typed under Details, and its block
// is deleted. When Undo brings the block back, the words are in their field again, not sent, and the bar stops naming
// them (docs/TEXT-OWNER.md, "Undo and Redo"). Until the yes, and after a no, the bar still names them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
const SUMM = /“One” was deleted, so words you hadn’t applied there are gone: summ/;
const LEAD = /“Two” was deleted, so words you hadn’t applied there are gone: lead/;
/** Only the title is placed, so that the app may delete the others. */
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  ...['One', 'Two', 'Three'].map((text, i) => ({ id: `p${i + 1}`, type: 'paragraph', text }))],
layout: { mode: 'place', article: true, compactOrder: 'article', relations: [],
  grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 2, 21] } } } } } });

/** @param {import('node:test').TestContext} t @param {string} [contract] */
async function page(t, contract = '0.1') {
  const main = doc.createElement('main');
  doc.body.replaceChildren(main);
  const app = await mountAgilityEditor(main, { section: /** @type {any} */ (section()) });
  const editor = /** @type {any} */ (app.editor);
  t.after(app.destroy);
  /** @type {((well: boolean) => void)[]} */ const owed = [];
  /** @type {any[]} */ const sent = [];
  let rev = 1;
  editor.contract = contract;
  editor.accept = (/** @type {any[]} */ ops) => new Promise((yes, no) => {
    sent.push(...ops);
    owed.push((well) => well ? yes({ rev: String(++rev), field_revs: {} }) : no(new Error('No room')));
  });
  await quiet();
  const input = (/** @type {string} */ label) => /** @type {any} */ (doc.querySelector(`input[aria-label="${label}"]`));
  const it = { app, editor, owed, sent, input,
    has: (/** @type {string} */ id) => editor.section.blocks.some((/** @type {any} */ each) => each.id === id),
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async name(/** @type {string} */ id, /** @type {string} */ words, label = 'Field name') {
      await it.choose(id);
      const box = input(label);
      box.focus();
      box.value = words;
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      box.blur();
      await quiet();
    },
    async answer(well = true) {
      assert.ok(owed.length, 'the app was asked');
      owed.shift()?.(well);
      await quiet();
    },
    /** The author deletes the block, and the app says yes. */
    async deletes(/** @type {string} */ id) {
      await it.choose(id);
      editor.deleteBlock();
      await quiet();
      await it.answer();
      assert.equal(it.has(id), false);
    },
    /** @param {'undo' | 'redo'} side */
    async step(side) { app[side](); await quiet(); },
    async field(/** @type {string} */ id) { await it.choose(id); return input('Field name').value; },
    shown: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((each) => !each.hidden)
      .map((each) => each.textContent).join(' '),
    waits: () => doc.querySelector('[data-slot=agility-field-kept]')?.textContent,
  };
  return it;
}

for (const contract of ['0.1', '0.2']) {
  test(`contract ${contract}: the words are in their field again after the app’s yes, and aren’t sent`, async (t) => {
    const me = await page(t, contract);
    await me.name('p1', 'summ');
    await me.name('p1', 'Summary', 'Field title');
    await me.deletes('p1');
    assert.match(me.shown(), SUMM);
    await me.step('undo');
    assert.equal(me.has('p1'), false, 'the app has yet to answer');
    assert.match(me.shown(), SUMM);
    await me.answer();
    assert.equal(me.has('p1'), true);
    assert.doesNotMatch(me.shown(), /gone/, 'the bar says so at once');
    assert.equal(await me.field('p1'), 'summ');
    assert.equal(me.input('Field title').value, 'Summary');
    assert.equal(me.sent.length, 2, 'the deletion and its Undo');
    assert.equal(me.owed.length, 0);
    assert.doesNotMatch(JSON.stringify(me.sent), /summ/i);
    assert.equal(me.app.unsaved, true, 'leaving asks');
  });
}

test('after the app’s no they are still named, and the next Undo that it takes brings them back', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  await me.step('undo');
  await me.answer(false);
  assert.equal(me.has('p1'), false);
  assert.match(me.shown(), SUMM);
  assert.equal(me.waits(), '', 'nor does the panel say that they wait at a block');
  await me.step('undo');
  await me.answer();
  assert.doesNotMatch(me.shown(), SUMM);
  assert.equal(await me.field('p1'), 'summ');
});

test('an app that never answers: they stay named, and are in no other block’s field', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  await me.step('undo');
  assert.equal(await me.field('p2'), '');
  assert.equal(await me.field('p3'), '');
  assert.match(me.shown(), SUMM);
  assert.equal(me.waits(), '');
});

test('a late yes, when the author writes in another block’s field by then: both keep their own', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  await me.step('undo');
  await me.name('p2', 'lead');
  await me.choose('p3');
  await me.answer();
  assert.doesNotMatch(me.shown(), /gone/);
  assert.equal(await me.field('p1'), 'summ');
  assert.equal(await me.field('p2'), 'lead');
  assert.equal(await me.field('p3'), '');
});

test('Undo, Redo and Undo again: back, named, and back, and what was written last is what comes', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  await me.step('undo');
  await me.answer();
  await me.step('redo');
  assert.doesNotMatch(me.shown(), /gone/, 'the block is still there');
  await me.answer();
  assert.match(me.shown(), SUMM);
  await me.step('undo');
  await me.answer();
  assert.equal(await me.field('p1'), 'summ');
  assert.doesNotMatch(me.shown(), /gone/);
  await me.name('p1', 'newer');
  await me.step('redo');
  await me.answer();
  assert.match(me.shown(), /gone: newer/);
  await me.step('undo');
  await me.answer();
  assert.equal(await me.field('p1'), 'newer');
  assert.doesNotMatch(me.shown(), /gone/);
});

for (const how of ['one at a time', 'pressed twice at once']) {
  test(`two fields, and Undo ${how}: each comes back with its own block`, async (t) => {
    const me = await page(t), twice = how !== 'one at a time';
    await me.name('p1', 'summ');
    await me.name('p2', 'lead');
    await me.deletes('p1');
    await me.deletes('p2');
    assert.match(me.shown(), SUMM);
    assert.match(me.shown(), LEAD);
    await me.step('undo');
    if (twice) await me.step('undo');
    await me.answer();
    assert.deepEqual([me.has('p1'), me.has('p2')], [false, true]);
    assert.match(me.shown(), SUMM);
    assert.doesNotMatch(me.shown(), LEAD);
    if (!twice) await me.step('undo');
    await me.answer();
    assert.doesNotMatch(me.shown(), /gone/);
    assert.equal(await me.field('p1'), 'summ');
    assert.equal(await me.field('p2'), 'lead');
  });
}

test('a new block with the same id gets none of them, and its own stay named when the first is back', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  assert.ok(me.editor.apply({ op: 'insert-after', afterId: 'p3', block: { id: 'p1', type: 'paragraph', text: 'New' } },
    'Added'));
  await me.answer();
  assert.equal(await me.field('p1'), '');
  assert.match(me.shown(), SUMM);
  await me.name('p1', 'other');
  await me.step('undo');
  await me.answer();
  assert.equal(me.has('p1'), false);
  assert.match(me.shown(), /gone: other/);
  await me.step('undo');
  await me.answer();
  assert.equal(await me.field('p1'), 'summ');
  assert.doesNotMatch(me.shown(), /gone: summ/);
  assert.match(me.shown(), /gone: other/);
});

test('Redo of the step that added the block brings them back too', async (t) => {
  const me = await page(t);
  assert.ok(me.editor.apply({ op: 'insert-after', afterId: 'p3', block: { id: 'p4', type: 'paragraph', text: 'New' } },
    'Added'));
  await me.answer();
  await me.name('p4', 'summ');
  await me.step('undo');
  await me.answer();
  assert.match(me.shown(), /gone: summ/);
  await me.step('redo');
  await me.answer();
  assert.equal(await me.field('p4'), 'summ');
  assert.doesNotMatch(me.shown(), /gone/);
});

test('a page that is locked when the yes comes: they are in their field, shut until the lock lifts', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  await me.step('undo');
  me.editor.readOnly = true;
  await quiet();
  await me.answer();
  assert.equal(me.has('p1'), true);
  assert.doesNotMatch(me.shown(), /gone/);
  assert.equal(await me.field('p1'), 'summ');
  assert.equal(me.input('Field name').disabled, true);
  me.editor.readOnly = false;
  await quiet();
  assert.equal(me.input('Field name').value, 'summ');
  assert.equal(me.input('Field name').disabled, false);
  await me.choose('p2');
  assert.equal(await me.field('p1'), 'summ');
  assert.equal(me.input('Field name').disabled, false);
});

/** @param {ParentNode} root @returns {boolean[]} */
function disabled(root) {
  return ['Edit paragraph', 'Lead paragraph', 'Field name', 'Field title'].map(label => {
    const part = root.querySelector(`ui-button[aria-label="${label}"], input[aria-label="${label}"]`);
    assert.ok(part, label);
    return part.hasAttribute('disabled');
  });
}

test('a paragraph chosen while locked can be edited as soon as the lock lifts', async (t) => {
  const me = await page(t);
  me.editor.readOnly = true;
  await me.choose('p1');
  assert.deepEqual(disabled(doc), [true, true, true, true]);
  me.editor.readOnly = false;
  await quiet();
  assert.deepEqual(disabled(doc), [false, false, false, false]);
  const edit = doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
  assert.ok(edit instanceof view.HTMLElement);
  edit.click();
  await quiet();
  assert.equal(me.editor.querySelector('[data-block-id=p1] [aria-label="Edit paragraph"] textarea').value, 'One');
});

test('the caret stays in the unfinished field name through a lock and unlock', async (t) => {
  const me = await page(t);
  await me.choose('p1');
  const box = me.input('Field name');
  box.focus();
  box.value = 'summ';
  box.dispatchEvent(new view.Event('input', { bubbles: true }));
  box.setSelectionRange(2, 2);
  for (const locked of [true, false]) {
    me.editor.readOnly = locked;
    await quiet();
    assert.equal(doc.activeElement, box);
    assert.equal(box.disabled, false, 'disabling the focused input would blur it in a browser');
    assert.deepEqual([box.value, box.selectionStart, box.selectionEnd, me.app.unsaved], ['summ', 2, 2, true]);
  }
});

test('each editor wakes only its own panel, and a removed panel stays off', async (t) => {
  doc.body.replaceChildren();
  const [a, b] = ['first', 'second'].map(panelId => {
    const editor = /** @type {any} */ (doc.createElement('bp-agility'));
    doc.body.append(editor);
    editor.section = section();
    const panel = mountBindingPanel(editor, doc.body, { panelId });
    t.after(() => { if (panel.host.isConnected) panel.destroy(); editor.remove(); });
    editor.readOnly = true;
    editor.select(['p1']);
    return { editor, panel };
  });
  await quiet();
  assert.deepEqual(disabled(a.panel.host), [true, true, true, true]);
  assert.deepEqual(disabled(b.panel.host), [true, true, true, true]);
  a.editor.readOnly = false;
  await quiet();
  assert.deepEqual(disabled(a.panel.host), [false, false, false, false]);
  assert.deepEqual(disabled(b.panel.host), [true, true, true, true]);
  b.panel.destroy();
  b.editor.readOnly = false;
  await quiet();
  assert.equal(b.panel.host.isConnected, false);
  assert.deepEqual(disabled(b.panel.host), [true, true, true, true]);
});

test('a page that is locked before Undo: nothing is undone, and they stay named', async (t) => {
  const me = await page(t);
  await me.name('p1', 'summ');
  await me.deletes('p1');
  me.editor.readOnly = true;
  await me.step('undo');
  assert.equal(me.owed.length, 0, 'the app isn’t asked');
  assert.match(me.shown(), SUMM);
  me.editor.readOnly = false;
  await me.step('undo');
  await me.answer();
  assert.equal(await me.field('p1'), 'summ');
  assert.doesNotMatch(me.shown(), /gone/);
});

test('Undo pressed while the deletion is on its way isn’t taken: named at its yes, and back with the next Undo',
  async (t) => {
    const me = await page(t);
    await me.name('p1', 'summ');
    me.editor.deleteBlock();
    await quiet();
    await me.step('undo');
    await me.answer();
    assert.deepEqual([me.has('p1'), me.owed.length], [false, 0]);
    assert.match(me.shown(), SUMM);
    await me.step('undo');
    await me.answer();
    assert.equal(await me.field('p1'), 'summ');
    assert.doesNotMatch(me.shown(), /gone/);
  });
