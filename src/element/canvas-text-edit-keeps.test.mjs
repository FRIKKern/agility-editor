import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { byTouch } from '../canvas/hands.js';
import {
  box, createM1Page, dispatchFrom, edits, editing, field, flush, key, node, status,
} from './text-edit-harness.mjs';

// The in-place text box never loses words: a render, a refusal or a press on another block mid-edit.

test('mid-edit: a selection keeps the box, a frame change commits, a new section announces the drop', async () => {
  const picked = editing('h1');
  picked.area.value = 'Hello';
  picked.el.select(['p1']);
  assert.equal(box(picked.el, 'h1'), picked.area, 'a selection change does not re-render');
  key(picked.area, 'Enter');
  assert.equal(field(picked.el, 'h1', 'heading'), 'Hello', 'the words do not depend on the selection');

  const framed = editing('h1');
  framed.area.value = 'Hello';
  framed.el.frame = 'compact';
  assert.equal(box(framed.el, 'h1'), undefined, 'the render removed the box');
  await flush();
  assert.equal(field(framed.el, 'h1', 'heading'), 'Hello');
  assert.equal(framed.details('ops').length, 1);
  assert.equal(status(framed.el), null, 'nothing to announce');

  const replaced = editing('h1');
  replaced.area.value = 'Hello';
  replaced.el.section = createM1Page();
  await flush();
  assert.deepEqual(replaced.details('ops'), []);
  assert.equal(field(replaced.el, 'h1', 'heading'), 'Welcome');
  assert.equal(status(replaced.el).textContent, 'Hero not saved: the document was replaced. Dropped: Hello');
});

test('read-only mid-edit keeps the box and its words, says why, and commits once writable again', async () => {
  const { el, details, area } = editing('h1');
  area.value = 'Hello';
  el.readOnly = true;
  assert.equal(key(area, 'Enter').defaultPrevented, true);
  assert.equal(box(el, 'h1'), area);
  assert.equal(area.value, 'Hello');
  assert.match(status(el).textContent, /^Hero not saved: the editor is read-only\. The words stay in the box/);
  assert.deepEqual(details('error'), [], 'refused before apply, so no error event');
  dispatchFrom(area, 'blur');
  await flush();
  assert.equal(box(el, 'h1'), area, 'a refused blur keeps the box too');
  el.readOnly = false;
  key(area, 'Enter');
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
  assert.equal(details('ops').length, 1);
});

test('by touch a refused text says to tap in it and outside it, and that sends it again', async () => {
  const { el, doc, area } = editing('h1');
  doc.defaultView.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  area.value = 'Hello';
  el.readOnly = true;
  dispatchFrom(area, 'blur');
  await flush();
  assert.match(status(el).textContent, /The words stay in the box\. Tap in the text, then outside it, to retry\.$/);
  el.readOnly = false;
  area.focus();
  area.blur();
  await flush();
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
});

test('an editor taken down with a text open follows nothing on the page any more', () => {
  const { el, doc, area } = editing('h1'), win = doc.defaultView;
  const keys = () => getEventListeners(win, 'keydown').length;
  const said = area.getAttribute('aria-description');
  assert.ok(said && keys() > 0, 'open, it follows what the author uses');
  el.remove();
  el.disconnectedCallback();
  assert.equal(keys(), 0);
  win.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
  assert.equal(area.getAttribute('aria-description'), said);
  assert.equal(byTouch(/** @type {any} */ (doc)), false);
});

test('a commit while a save is in flight keeps the words, and the save landing commits them', async () => {
  const { el, details, area } = editing('h1');
  /** @type {(value: unknown) => void} */ let land = () => {};
  el.accept = () => new Promise((resolve) => { land = resolve; });
  area.value = 'Hello';
  assert.equal(el.apply({ op: 'patch-block', id: 'p1', set: { text: 'Saving' } }), true);
  key(area, 'Enter');
  assert.equal(box(el, 'h1'), area);
  assert.match(status(el).textContent, /^Hero not saved: a save is still in progress\./);
  assert.deepEqual(details('ops'), []);
  el.accept = null;
  land({ rev: '1' });
  await flush();
  assert.deepEqual(edits(details).map((ops) => ops[0].set), [{ text: 'Saving' }, { heading: 'Hello' }]);
});

test('pressing another block commits after the press, so that block still drags', async () => {
  const { el, doc, details, area } = editing('h1');
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  doc.defaultView.getComputedStyle = () => ({
    gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px '.repeat(10),
  });
  let captured;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (id) => { captured = id; },
    hasPointerCapture: (id) => captured === id,
    releasePointerCapture: () => { captured = undefined; },
  });
  const other = node(el, 'p1');
  other.getBoundingClientRect = () => {
    const [r0, c0, r1, c1] = other.getAttribute('data-area').split(',').map(Number);
    return { left: (c0 - 1) * 30, top: (r0 - 1) * 30, width: (c1 - c0) * 30, height: (r1 - r0) * 30 };
  };
  const send = (type, dx, target = canvas) => dispatchFrom(target, type, {
    isPrimary: true, button: 0, pointerId: 1, clientX: 50 + dx, clientY: 120,
  });
  area.value = 'Hello';
  send('pointerdown', 0, other);
  await Promise.resolve();
  assert.deepEqual(el.selected, ['p1']);
  assert.equal(captured, 1, 'the press on the other block is a drag');
  assert.equal(box(el, 'h1'), area, 'nothing commits mid-press');
  send('pointermove', 60);
  send('pointerup', 60);
  await flush();
  assert.deepEqual(edits(details).map((ops) => ops.map(({ op, id }) => `${op} ${id}`)),
    [['place p1'], ['patch-block h1']]);
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
  assert.equal(el.undo(), true);
  assert.equal(el.undo(), true, 'two steps: the words, then the drag');
});

test('a box left open by a refused blur still commits when a render removes it, unfocused', async () => {
  const { el, doc, details, area } = editing('h1');
  area.value = 'Hello';
  el.readOnly = true;
  node(el, 'p1').focus();
  await flush();
  assert.equal(box(el, 'h1'), area);
  assert.notEqual(doc.activeElement, area);
  el.readOnly = false;
  el.frame = 'compact';
  await flush();
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
  assert.equal(details('ops').length, 1);
});

test('unlocking the page stores words that were left while it was locked, with no other change', async () => {
  const { el, details, area } = editing('h1');
  area.value = 'Hello';
  el.readOnly = true;
  node(el, 'p1').focus();
  await flush();
  el.refreshValues();
  await flush();
  assert.equal(box(el, 'h1').value, 'Hello', 'locked and drawn again, they are still there');
  assert.deepEqual(details('ops'), []);
  el.readOnly = false;
  await flush();
  assert.equal(field(el, 'h1', 'heading'), 'Hello');
  assert.equal(box(el, 'h1'), undefined);
  assert.equal(details('ops').length, 1);
});

test('unlocking the page leaves a text the author is in as it is', async () => {
  const { el, doc, details, area } = editing('h1');
  area.value = 'Hello';
  el.readOnly = true;
  key(area, 'Enter');
  el.readOnly = false;
  await flush();
  assert.equal(box(el, 'h1'), area);
  assert.equal(doc.activeElement, area);
  assert.deepEqual(details('ops'), []);
});

test('unlocked, an app that says no is asked once, however often the page is locked and unlocked', async () => {
  const { el, area } = editing('h1');
  let asks = 0;
  el.accept = async () => { asks++; throw new Error('no'); };
  area.value = 'Hello';
  el.readOnly = true;
  node(el, 'p1').focus();
  await flush();
  for (let i = 0; i < 3; i++) {
    el.readOnly = false;
    for (let n = 0; n < 5; n++) await flush();
    el.refreshValues();
    await flush();
    el.readOnly = true;
  }
  assert.equal(asks, 1);
  assert.equal(box(el, 'h1').value, 'Hello');
});

// Enter saves the first words, and the host locks the page while it does. The next ones are left before it is over.
async function leftDuringASave(/** @type {boolean} */ fails) {
  const page = editing('p1'), { el, area } = page;
  el.addEventListener('bp-agility:ops', () => { el.readOnly = true; }, { once: true });
  area.value = 'First';
  area.setSelectionRange(5, 5);
  key(area, 'Enter');
  const open = () => /** @type {any} */ (el.querySelectorAll('[data-slot="agility-text"]'));
  assert.equal(open().length, 1);
  open()[0].value = 'Second';
  node(el, 'h1').focus();
  await flush();
  assert.equal(el.readOnly, true);
  if (fails) el.setAttribute('draft-unsaved', '');
  el.readOnly = false;
  if (!fails) el.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Theirs' } });
  await flush();
  return { ...page, open, texts: () => el.section.blocks.map(({ text }) => text) };
}

for (const fails of [true, false]) {
  const why = fails ? 'the save before them fails' : 'another step comes as the page is unlocked';
  /** @type {[string, (el: any) => void][]} */ const ways = [
    ['the page is unlocked again', (el) => { el.readOnly = true; el.readOnly = false; }],
    ['the page is drawn again', (el) => { el.refreshValues(); }],
    ['the page gets another width', (el) => { el.frame = 'compact'; }]];
  for (const [when, then] of ways) {
    test(`words left during a save, and ${why}: they are stored when ${when}`, async () => {
      const { el, open, texts } = await leftDuringASave(fails);
      if (open().length) assert.equal(open()[0].value, 'Second', 'until then they stay in the box');
      then(el);
      await flush();
      await flush();
      assert.equal(open().length, 0);
      assert.equal(texts().filter((text) => text === 'Second').length, 1, 'once');
    });
  }

  test(`words left during a save, and ${why}: an app that says no to them is asked once`, async () => {
    const { el, open } = await leftDuringASave(fails);
    let asks = 0;
    el.accept = async () => { asks++; throw new Error('no'); };
    for (let i = 0; i < 4; i++) {
      el.refreshValues();
      for (let n = 0; n < 5; n++) await flush();
      el.readOnly = true;
      el.readOnly = false;
      for (let n = 0; n < 5; n++) await flush();
    }
    assert.equal(asks, 1);
    assert.equal(open()[0].value, 'Second');
  });
}
