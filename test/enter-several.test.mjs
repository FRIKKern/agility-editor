import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { slow } from '../test-support/slow-app.mjs';

const ONE = 'Choose one block to write in.';
const LOST = '“x” was not written: no text is open. Choose a text and press Enter to write.';
const IDS = ['first', 'next', 'last'];

/** @param {any} t @param {string} contract @param {number} count */
async function chosen(t, contract, count) {
  t.after(() => t.mock.timers.reset());
  const me = await slow(t, IDS.map(id => ({ id, type: 'paragraph', text: id })));
  const { editor, key } = me, accept = editor.accept;
  editor.contract = contract;
  if (contract === '0.2') editor.accept = async () => ({ ...await accept(), field_revs: {} });
  const section = editor.section;
  Object.assign(section.layout.frames.wide.places, { next: { area: [2, 5, 3, 21] }, last: { area: [3, 5, 4, 21] } });
  editor.section = section;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const select = async () => {
    editor.focusBlock('first');
    for (let i = 1; i < count; i++) await key('ArrowDown', { shiftKey: true });
    deepEqual(editor.selected, IDS.slice(0, count));
    deepEqual(me.caret(), [IDS[count - 1]]);
  };
  await select();
  const aloud = editor.querySelector('[data-slot=agility-said-aloud][role=status]');
  return { ...me, select,
    bar: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > :not([hidden])')].map(p => p.textContent),
    heard() {
      t.mock.timers.tick(60);
      return [...aloud.children].map(p => p.textContent);
    } };
}

for (const contract of ['0.1', '0.2']) for (const count of [2, 3]) {
  test(`${contract}, ${count} chosen: Enter explains once per choice and the next letter is named`, async t => {
    const me = await chosen(t, contract, count);
    const before = me.bar();
    ok(before[0].startsWith(`${count} blocks selected.`));
    await me.key('Enter', { isComposing: true });
    deepEqual(me.bar(), before);
    me.heard();
    t.mock.timers.tick(2100);
    for (const repeat of [false, true, false]) equal((await me.press('Enter', { repeat })).defaultPrevented, false);
    deepEqual(me.boxes(), []);
    deepEqual(me.bar(), [ONE]);
    deepEqual(me.heard(), [ONE]);
    await me.press('x');
    deepEqual(me.bar(), [LOST]);
    deepEqual(me.heard(), [LOST]);
    deepEqual(me.words(), IDS);
    await me.select();
    me.heard();
    t.mock.timers.tick(2100);
    await me.key('Enter');
    deepEqual(me.heard(), [ONE]);
  });

  test(`${contract}, ${count} chosen: Enter drops a lift, another Enter leaves the wait and answer intact`, async t => {
    const me = await chosen(t, contract, count);
    const waits = `Dropping ${count} blocks. The page waits for an answer.`;
    await me.key(' ');
    await me.key('ArrowRight');
    me.heard();
    t.mock.timers.tick(2100);
    await me.key('Enter');
    equal(me.waiting(), 1);
    deepEqual(me.bar(), [waits]);
    await me.key('Enter');
    deepEqual(me.heard(), [ONE]);
    ok(me.bar().includes(ONE) && me.bar().includes(waits));
    t.mock.timers.tick(100);
    deepEqual(me.heard(), [waits]);
    if (count === 3) {
      await me.press('x');
      ok(me.bar().includes(LOST) && me.bar().includes(waits));
      deepEqual(me.heard(), [LOST]);
      me.fail('no');
    }
    await me.answer();
    equal(me.waiting(), 0);
    const answer = count === 3 ? 'Could not move selected blocks. No room' : 'Dropped 2 blocks';
    ok(me.bar().includes(answer), String(me.bar()));
    deepEqual(me.heard(), [answer]);
    if (count === 2) {
      await me.press('x');
      ok(me.bar().includes(LOST) && me.bar().includes(answer));
      deepEqual(me.heard(), [LOST]);
    }
  });
}

async function dropping(t, contract = '0.2', count = 2) {
  const me = await chosen(t, contract, count);
  await me.key(' ');
  await me.key('ArrowRight');
  me.heard();
  t.mock.timers.tick(2100);
  await me.key('Enter');
  equal(me.waiting(), 1);
  await me.key('Enter');
  return me;
}

for (const contract of ['0.1', '0.2']) for (const count of [2, 3]) {
  test(`${contract}, ${count} chosen: Undo and Redo of a drop leave the same choice`, async t => {
    const me = await dropping(t, contract, count);
    const choices = [];
    me.editor.addEventListener('bp-agility:select', e => choices.push(e.detail.ids));
    deepEqual(me.heard(), [ONE]);
    await me.answer();
    for (const redo of [false, true]) {
      await me.key('z', { ctrlKey: true, shiftKey: redo });
      equal(me.waiting(), 1);
      await me.answer();
      deepEqual(choices, []);
      deepEqual(me.editor.selected, IDS.slice(0, count));
      const message = (redo ? 'Redid' : 'Undid') + ': moved selected blocks.';
      ok(me.bar().includes(message), String(me.bar()));
      me.heard();
      t.mock.timers.tick(2100);
      await me.key('Enter');
      deepEqual(me.heard(), []);
      deepEqual(me.bar(), [message]);
    }
  });
}

for (const way of ['Escape', 'click', 'selection', 'page']) {
  test(way + ' before the advice is read leaves no advice to hear or see', async t => {
    const me = await dropping(t), { editor, canvas } = me;
    ok(me.bar().includes(ONE));
    if (way === 'Escape') await me.key('Escape');
    if (way === 'click') {
      const event = new editor.ownerDocument.defaultView.Event('pointerdown', { bubbles: true, cancelable: true });
      canvas.querySelector('[data-block-id=first]').dispatchEvent(Object.assign(event, { button: 0, isPrimary: true }));
    }
    if (way === 'selection') editor.select(['next']);
    if (way === 'page') editor.section = editor.section;
    deepEqual(editor.selected, way === 'page' ? [] : [way === 'selection' ? 'next' : 'first']);
    ok(!me.bar().includes(ONE));
    deepEqual(me.heard(), way === 'Escape' ? ['Only Paragraph “first” is selected now.'] : []);
    await me.answer();
  });
}

for (const reconnect of [false, true]) {
  test('leaving the canvas clears the extra line, reconnect: ' + reconnect, async t => {
    const me = await dropping(t), { editor } = me;
    await me.press('x');
    await me.answer();
    ok(me.bar().includes(LOST) && me.bar().includes('Dropped 2 blocks'));
    const parent = editor.parentElement, input = editor.ownerDocument.createElement('input');
    if (reconnect) { editor.remove(); parent.append(editor); }
    parent.append(input);
    input.focus();
    t.mock.timers.tick(11000);
    deepEqual(me.bar(), reconnect ? ['Dropped 2 blocks'] : []);
  });
}

test('a quick drop answer and pasted words are heard along with the advice', async t => {
  const me = await dropping(t);
  const paste = new me.editor.ownerDocument.defaultView.Event('paste', { bubbles: true, cancelable: true });
  me.box().dispatchEvent(Object.assign(paste, { clipboardData: { getData: () => 'Morning' } }));
  await me.answer();
  const lost = LOST.replace('“x”', '“Morning”'), done = 'Dropped 2 blocks';
  deepEqual(me.bar(), [done, lost]);
  deepEqual(me.heard().sort(), [ONE, done, lost].sort());
  deepEqual(me.words(), IDS);
});

test('choosing the same pair again before the first reading leaves only one request', async t => {
  const me = await chosen(t, '0.2', 2);
  me.heard();
  t.mock.timers.tick(2100);
  await me.key('Enter');
  me.editor.select(['next']);
  me.editor.select(IDS.slice(0, 2));
  await me.key('Enter');
  deepEqual(me.bar(), [ONE]);
  deepEqual(me.heard(), [ONE]);
});

test('Space while waiting clears the advice and keeps the drop answer', async t => {
  const me = await dropping(t);
  await me.key(' ');
  deepEqual(me.bar(), ['Dropping 2 blocks. The page waits for an answer.']);
  await me.answer();
  deepEqual(me.bar(), ['Dropped 2 blocks']);
  deepEqual(me.heard(), ['Dropped 2 blocks']);
});

test('a lock before the reading cancels writing advice without cancelling the drop answer', async t => {
  const me = await dropping(t);
  me.editor.readOnly = true;
  await me.answer();
  deepEqual(me.heard(), ['Dropped 2 blocks']);
  deepEqual(me.bar(), ['Dropped 2 blocks']);
});
