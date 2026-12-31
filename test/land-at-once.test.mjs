// The hand has let go. The author can write on the page they see, while only the last confirmed page can be saved.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { ease, look, startClock } from '../test-support/flight-clock.mjs';
import { article, open, sleep } from '../test-support/held-article.mjs';
import { moved, old, saving, yes } from '../test-support/move-in-save.mjs';
import { quiet, view } from '../test-support/slow-app.mjs';

const BEFORE = 'b0,b1,b2,b3,b4,b5', AFTER = 'b0,b2,b3,b1,b4,b5';
const focus = () => /** @type {any} */ (view.document.activeElement);
const key = (/** @type {string} */ key, more = {}) =>
  focus().dispatchEvent(new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
function type(/** @type {string} */ words) {
  for (const letter of words) if (key(letter)) {
    const box = focus();
    equal(box.localName, 'textarea');
    box.setRangeText(letter, box.selectionStart, box.selectionEnd, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
}

/** @param {import('node:test').TestContext} t */
function waiting(t) {
  const first = Promise.withResolvers(), asked = [], events = [];
  const page = open(t, 6, { accept(ops, fence) {
    asked.push({ ops, fence });
    return asked.length === 1 ? first.promise : yes('next');
  } });
  const { editor, node, canvas, hand } = page;
  editor.addEventListener('bp-agility:ops', ev => events.push(ev.detail));
  // Here the grid has six equal tracks. A change of grid-row moves the words even in the same element.
  const proto = view.Element.prototype, rect = proto.getBoundingClientRect;
  proto.getBoundingClientRect = /** @type {any} */ (function read() {
    const box = rect.call(this), block = this.closest('[data-block-id]');
    if (block && canvas.contains(block)) {
      box.top = 100 + (parseInt(block.style.gridRow) - 1) * 80;
      box.bottom = box.top + 80;
    }
    return box;
  });
  const clock = startClock(), before = editor.section;
  const words = id => node(id).firstElementChild;
  const row = id => parseInt(node(id).style.gridRow);
  const offset = id => clock.offset(words(id))[1];
  const drop = async (ids = ['b1'], copy = false) => {
    editor.select(ids);
    const more = { altKey: copy }, y = copy ? 590 : ids.length > 1 ? 400 : 320;
    await hand.down(words('b1'), { x: 300, y: 190 }, more);
    await page.move(300, y, more);
    if (copy) await page.move(300, y, more);
    await page.letGo(300, y, more);
    equal(asked.length, 1, 'the drop was sent once');
    deepEqual(editor.section, before);
    equal(events.length, 0);
  };
  async function answer(well) {
    if (well) first.resolve(yes('move')); else first.reject(new Error('No room'));
    await quiet();
    await sleep(50);
  }
  return { ...page, clock, asked, events, words, row, offset, drop, answer, before };
}

for (const well of [true, false]) {
  const how = well ? 'yes' : 'no';
  for (const way of ['click', 'Enter']) test(`${way}, then ${how} — the same text and caret all the way`, async t => {
    const { drop, answer, editor, hand, words, clock, offset, order } = waiting(t);
    await drop();
    clock.to(350);
    const at = way === 'click' ? 3 : 10;
    if (way === 'click') {
      const proto = view.Range.prototype, rects = proto.getClientRects;
      t.after(() => { proto.getClientRects = rects; });
      proto.getClientRects = /** @type {any} */ (function line() {
        return [{ top: 260, bottom: 280, left: 120 + 10 * this.startOffset, right: 120 + 10 * this.endOffset }];
      });
      await hand.click(words('b3'), { x: 151, y: 270 });
    } else { editor.focusBlock('b3'); key('Enter'); }
    await quiet();
    type('xyz');
    const box = focus(), original = 'Words of 3';
    const check = inserted => {
      ok(box.isConnected && box === focus() && words('b3').contains(box));
      deepEqual([box.value, box.selectionStart, box.selectionEnd],
        [original.slice(0, at) + inserted + original.slice(at), at + inserted.length, at + inserted.length]);
    };
    check('xyz');
    equal(editor.section.blocks[3].text, original);
    await answer(well);
    check('xyz');
    equal(order(), well ? AFTER : BEFORE);
    clock.to(450);
    if (well) equal(offset('b3'), 0);
    else ok(Math.abs(offset('b3') + 80 * (1 - ease(.5))) < .01);
    type('å');
    check('xyzå');
    clock.to(550);
    check('xyzå');
    const value = box.value;
    key('Escape');
    await quiet();
    equal(editor.section.blocks.find(b => b.id === 'b3').text, value);
  });

  test(`guard — Undo in the wait, then ${how}, takes back only a confirmed move`, async t => {
    const { editor, asked, drop, answer, order, events, before } = waiting(t);
    await drop();
    ok(editor.undo());
    equal(asked.length, 1);
    await answer(well);
    deepEqual([order(), asked.length, events.map(e => e.history)], [BEFORE, well ? 2 : 1, well ? [undefined, 'undo'] : []]);
    if (well) equal(asked[1].fence.ifRev, 'move');
    deepEqual(editor.section.blocks, before.blocks);
  });

  test(`guard — the next arrow waits for the drop, then ${how}`, async t => {
    const { editor, asked, drop, answer, order, events, before } = waiting(t);
    await drop();
    key('ArrowDown', { altKey: true });
    equal(asked.length, 1);
    await answer(well);
    deepEqual([order(), asked.length, events.length], [well ? 'b0,b2,b3,b4,b1,b5' : BEFORE, well ? 2 : 1, well ? 2 : 0]);
    if (well) equal(asked[1].fence.ifRev, 'move');
    deepEqual(editor.section.blocks.find(b => b.id === 'b1'), before.blocks[1]);
  });

  test(`an open text stays in its own block through the drop and a ${how}`, async t => {
    const page = waiting(t), { editor, node, drop, answer, row } = page;
    editor.focusBlock('b3');
    key('Enter');
    const box = focus();
    type('!');
    box.setSelectionRange(2, 6);
    await drop();
    const kept = () => {
      ok(box.isConnected && node('b3').contains(box));
      deepEqual([box.value, box.selectionStart, box.selectionEnd], ['Words of 3!', 2, 6]);
    };
    kept();
    box.focus();
    equal(row('b3'), 3);
    await answer(well);
    kept();
    equal(row('b3'), well ? 3 : 4);
  });

  test(`Alt-drag leaves the original and lands a copy before a ${how}`, async t => {
    const { drop, answer, asked, words, node, row, editor } = waiting(t);
    await drop(['b1'], true);
    const id = asked[0].ops.find(o => o.op === 'insert-after').block.id;
    ok(node(id));
    deepEqual([row('b1'), row(id), words(id).textContent], [2, 7, 'Words of 1']);
    equal(editor.section.blocks.length, 6);
    await answer(well);
    equal(Boolean(node(id)), well);
    equal(editor.section.blocks.length, well ? 7 : 6);
    equal(words('b1').textContent, 'Words of 1');
  });
}

test('the card and both neighbours land together, then a no sends them back together', async t => {
  const { drop, answer, clock, node, row, held, lines, order, offset } = waiting(t);
  await drop();
  deepEqual([held(), lines(), order()], [false, [], BEFORE]);
  const ids = ['b1', 'b2', 'b3'];
  deepEqual(ids.map(row), [4, 2, 3]);
  for (const start of [0, 400]) {
    clock.to(start);
    if (start) await answer(false);
    for (const ms of [0, 100, 199, 200]) {
      clock.to(start + ms);
      const distance = start ? [160, -80, -80] : [-30, 80, 80];
      ids.forEach((id, i) => ok(Math.abs(offset(id) - distance[i] * (1 - ease(ms / 200))) < .01, id));
      equal(look(clock, node('b1')).papers.length, Number(ms < 200));
    }
  }
  deepEqual(ids.map(row), [2, 3, 4]);
});

test('several blocks land together before a yes and stay there', async t => {
  const { drop, answer, row, clock, order, words } = waiting(t);
  await drop(['b1', 'b3']);
  deepEqual(['b2', 'b4', 'b1', 'b3'].map(row), [2, 3, 4, 5]);
  clock.to(400);
  await answer(true);
  equal(order(), 'b0,b2,b4,b1,b3,b5');
  for (const id of ['b1', 'b2', 'b3', 'b4']) deepEqual(clock.offset(words(id)), [0, 0]);
});

test('guard — a save sent in the wait and a reopen have only the confirmed page', async t => {
  const { app, editor, db, move, saved, answers, events, places, flush } = await saving(t);
  await saved();
  await move('pointer');
  await app.save();
  equal(db.posts.length, 2);
  deepEqual(db.posts[1].set.sections[0], editor.section);
  await app.reopen();
  await answers('yes');
  await flush();
  deepEqual(places(), { page: old, seen: old, stored: old });
  equal(editor.section.blocks[1].text, 'Edited');
  deepEqual(events, []);
});

test('guard — neither the bar nor the page claims a move before the answer', async t => {
  const { editor, move, saved, heard, bar, alert, events, answers } = await saving(t);
  await saved();
  const before = [editor.section, editor.rev, editor.fieldRevs];
  await move('pointer');
  deepEqual([editor.section, editor.rev, editor.fieldRevs], before);
  deepEqual(events, []);
  doesNotMatch([bar(), alert(), ...heard].join(' '), /moved|dropped|duplicated/i);
  await answers('yes');
  equal(events.length, 1);
});

test('guard — another page with reused ids stays still through the late answer', async t => {
  const { drop, answer, editor, clock, row, words } = waiting(t);
  await drop();
  const next = article(6);
  next.blocks[1].text = 'Replacement';
  editor.section = next;
  await answer(true);
  deepEqual([row('b1'), words('b1').textContent, clock.flying()], [2, 'Replacement', 0]);
});

test('the wait is given up, and a late yes stands on its own', async t => {
  const { move, saved, editor, answers, places, bar, flush } = await saving(t);
  await saved();
  await move('pointer');
  await sleep(40);
  deepEqual(places(), { page: old, seen: moved, stored: old });
  editor.rev = 'other';
  t.mock.timers.tick(10_000);
  await flush();
  match(bar(), /No answer came/);
  deepEqual(places(), { page: old, seen: old, stored: old });
  await answers('yes');
  deepEqual(places(), { page: moved, seen: moved, stored: old });
});

test('a late yes before the next frame cancels no drag', async t => {
  const { move, saved, editor, answers, bar, flush } = await saving(t);
  await saved();
  t.mock.method(view, 'requestAnimationFrame', () => 1);
  await move('pointer');
  editor.rev = 'other';
  t.mock.timers.tick(10_000);
  await flush();
  await answers('yes');
  equal(bar(), 'The answer came late: Paragraph “Draft” is moved now.');
});

// The response can come on either side of the first frame. Only a slow app earns a waiting mark.
for (const calm of [true, false]) test(`a faint edge only after 300 ms, reduced motion ${calm}`, async t => {
  const { matchMedia } = view;
  t.after(() => { Object.assign(view, { matchMedia }); });
  Object.assign(view, { matchMedia: query => ({ matches: calm && /reduced-motion/.test(query),
    addEventListener() {}, removeEventListener() {} }) });
  const { drop, answer, row, node, words, clock } = waiting(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await drop();
  equal(row('b1'), 4);
  if (calm) equal(clock.flying(), 0);
  clock.to(290);
  t.mock.timers.tick(290);
  doesNotMatch(node('b1').style.outline, /dashed/);
  t.mock.timers.tick(30);
  match(node('b1').style.outline, /dashed/);
  equal(clock.opacity(words('b1')) * clock.opacity(node('b1')), 1);
  await answer(true);
  t.mock.timers.tick(400);
  doesNotMatch(node('b1').style.outline, /dashed/);
  equal(row('b1'), 4);
  deepEqual(clock.offset(words('b1')), [0, 0]);
});

test('a second drag waits until the first answer, and a quick yes starts no second flight', async t => {
  const { drop, answer, order, node, clock, take, move, letGo, asked, held, row } = waiting(t);
  await drop();
  clock.to(100);
  await take('b4', 300, 430);
  await move(300, 500);
  await letGo(300, 500);
  deepEqual([held(), asked.length, order(), row('b1')], [false, 1, BEFORE, 4]);
  await answer(true);
  equal(order(), AFTER);
  clock.to(150);
  ok(Math.abs(look(clock, node('b1')).offset[1] + 30 * (1 - ease(.75))) < .01);
  clock.to(200);
  deepEqual(look(clock, node('b1')).offset, [0, 0]);
  await sleep(320);
  doesNotMatch(node('b1').style.outline, /dashed/);
});
