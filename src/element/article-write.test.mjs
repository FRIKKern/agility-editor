import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { core, keyboard, saving } from './article-key-harness.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const order = el => el.section.blocks.map(b => b.id).join();
const move = (keys, direction) => { assert.ok(keys.press(direction)); keys.release(); };
const undo = keys => assert.ok(keys.key('z', { metaKey: true }));
const held = (host, t, write = 1) => host === 'Core' ? core(startPage(), write) : saving(t, 0, write);

for (const host of ['Core', 'standalone']) {
  for (const focus of ['ArrowDown', 'click']) {
    test(host + ' keeps an Undo pressed during a save after ' + focus + ' changes the selection', async t => {
      const keys = await held(host, t);
      move(keys, 'Down');
      undo(keys);
      // Agility's own page takes it at once, and the next save stores it. Core waits for the host's answer.
      if (host === 'Core') assert.match(keys.message(), /Undo after saving/);
      else {
        assert.match(keys.message(), /^Undid: moved/);
        assert.deepEqual(keys.el.section, keys.page);
      }
      if (focus === 'click') keys.el.focusBlock('img');
      else keys.key('ArrowDown');
      assert.notDeepEqual(keys.el.selected, ['h1']);
      keys.finish();
      await setImmediate();
      assert.deepEqual(keys.el.section, keys.page);
      assert.equal(keys.details('ops').at(-1).history, 'undo');
      if ('puts' in keys) assert.deepEqual(keys.puts.at(-1).section, keys.page);
    });
  }

  test(host + ' counts both Undo requests and sends them on the accepted revision', async t => {
    const keys = await held(host, t, 2);
    move(keys, 'Down');
    await setImmediate();
    move(keys, 'Down');
    undo(keys);
    undo(keys);
    keys.finish();
    await setImmediate();
    assert.deepEqual(keys.el.section, keys.page);
    assert.deepEqual(keys.details('ops').map(event => event.history), [undefined, undefined, 'undo', 'undo']);
    if ('puts' in keys) {
      assert.deepEqual(keys.puts.map(write => write.rev), ['1', '2', '3'], 'one save for both');
      assert.deepEqual(keys.puts.at(-1).section, keys.page);
    }
    else assert.deepEqual(keys.calls.map(write => write.fence.ifRev), ['0', '2', '3', '4']);
  });

  test(host + ' accepts Down while the resize is still saving', async t => {
    const keys = await held(host, t);
    keys.key('ArrowLeft', { altKey: true, shiftKey: true });
    keys.release();
    move(keys, 'Down');
    keys.finish();
    await setImmediate();
    assert.equal(order(keys.el), 'p1,h1,img,a1');
    assert.deepEqual(keys.el.section.layout.frames.wide.places.h1.area, [3, 5, 6, 20]);
  });

  test(host + ' plans Down on the result of a pending Undo', async t => {
    const keys = await held(host, t, 2);
    move(keys, 'Down');
    await setImmediate();
    undo(keys);
    move(keys, 'Down');
    keys.finish();
    await setImmediate();
    assert.equal(order(keys.el), 'p1,h1,img,a1');
    assert.equal(keys.details('ops').length, 3);
  });
}

test('a standalone resize keeps its step title during its save, and Undo in the bar takes it back at once', async t => {
  const keys = await saving(t);
  const { el, puts, page } = keys;
  const button = /** @type {HTMLElement} */ (el.querySelector('[aria-label="Undo"]').childNodes[0]);
  const step = 'Undo: resize Heading “Welcome”';
  assert.ok(keys.key('ArrowLeft', { altKey: true, shiftKey: true }));
  keys.release();
  assert.equal(puts.length, 1);
  assert.ok(el.readOnly, 'the save is on its way');
  assert.equal(button.title, step);
  assert.equal(button.hasAttribute('data-disabled'), false);
  dispatchFrom(button, 'click');
  assert.deepEqual(el.section, page);
  assert.deepEqual([button.title, button.hasAttribute('data-disabled')], ['Undo', true], 'nothing more to undo');
  assert.equal(puts.length, 1);
  keys.finish();
  await setImmediate();
  assert.equal(el.readOnly, false);
  assert.deepEqual(puts.map(write => write.rev), ['1', '2']);
  assert.deepEqual(puts[1].section, page);
  assert.equal(button.title, 'Undo');
});

test('Core announces the accepted move even after selection changed during the write', async () => {
  const keys = core();
  move(keys, 'Down');
  keys.el.focusBlock('p1');
  keys.finish();
  await setImmediate();
  assert.deepEqual(keys.el.selected, ['p1']);
  assert.match(keys.message(), /Moved .*Block 2 of 4/);
});

test('Core applies a move for the new selection on top of the pending move', async () => {
  const keys = core();
  move(keys, 'Down');
  keys.el.focusBlock('p1');
  const p = /** @type {HTMLElement} */ (keys.el.querySelector('[data-block-id="p1"]'));
  assert.ok(dispatchFrom(p, 'keydown', { key: 'ArrowDown', altKey: true }).defaultPrevented);
  dispatchFrom(p, 'keyup', { key: 'Alt' });
  keys.finish();
  await setImmediate();
  assert.deepEqual(keys.el.section, keys.page);
  assert.equal(keys.calls.length, 2);
});

test('a move during the delete PUT applies to the remaining selection', async t => {
  const keys = await saving(t);
  keys.el.focusBlock('img');
  assert.ok(keys.el.deleteBlock());
  assert.deepEqual(keys.el.selected, ['a1']);
  const a = /** @type {HTMLElement} */ (keys.el.querySelector('[data-block-id="a1"]'));
  assert.ok(dispatchFrom(a, 'keydown', { key: 'ArrowUp', altKey: true }).defaultPrevented);
  dispatchFrom(a, 'keyup', { key: 'Alt' });
  keys.finish();
  await setImmediate();
  assert.equal(order(keys.el), 'h1,a1,p1');
  assert.deepEqual(keys.puts.at(-1).section, keys.el.section);
});

for (const reset of ['reverse', 'undo and redo']) {
  test('a fresh editor and a previous gesture agree after ' + reset, () => {
    const { el } = mount({ frame: 'wide' }, startPage());
    const keys = keyboard(el);
    move(keys, 'Right');
    move(keys, 'Down');
    if (reset === 'reverse') move(keys, 'Up');
    else { assert.ok(el.undo()); assert.ok(el.redo()); }
    const twin = mount({ frame: 'wide' }, el.section).el;
    move(keys, 'Down');
    move(keyboard(twin), 'Down');
    assert.deepEqual(el.section, twin.section);
    assert.equal(order(el), reset === 'reverse' ? 'p1,h1,img,a1' : 'p1,img,h1,a1');
  });
}

test('an extra Undo beyond the first move gets an explicit refusal after the write', async () => {
  const keys = core();
  move(keys, 'Down');
  undo(keys);
  undo(keys);
  keys.finish();
  await setImmediate();
  assert.deepEqual(keys.el.section, keys.page);
  assert.equal(keys.calls.length, 2);
  assert.match(keys.message(), /no saved move left to undo/i);
});

test('the editor explains when a new selection cannot move during a write', async () => {
  const keys = core();
  move(keys, 'Down');
  keys.el.select(['h1', 'p1']);
  assert.ok(keys.press('Down'));
  assert.match(keys.message(), /wait for saving/i);
  keys.finish();
  await setImmediate();
  assert.equal(keys.calls.length, 1);
  assert.equal(order(keys.el), 'p1,h1,img,a1');
});
