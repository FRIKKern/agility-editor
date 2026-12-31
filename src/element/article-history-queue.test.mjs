// Deferred writes reproduce the keyboard timing cases from the e91deb81 review without sleeps. A host that answers each
// step (Core) queues the next ones. Agility's own page (standalone) takes them at once and saves them after: nothing
// waits there, so nothing says it does, and Escape has nothing to cancel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { core, keyboard, saving } from './article-key-harness.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const undo = keys => assert.ok(keys.key('z', { metaKey: true }));
const redo = keys => assert.ok(keys.key('Z', { metaKey: true, shiftKey: true }));
const move = (keys, dir = 'Down') => { assert.ok(keys.press(dir)); keys.release(); };
const steps = keys => keys.details('ops').map(event => event.history ?? 'move');
const order = keys => keys.el.section.blocks.map(block => block.id).join();
/** What the status line says of a step that waits. */
const waits = (keys, host, words) => host === 'Core' ? assert.match(keys.message(), words)
  : assert.doesNotMatch(keys.message(), /after saving|cancelled/i);
const finish = async keys => { keys.finish(); await setImmediate(); };

for (const host of ['Core', 'standalone']) {
  const hold = (t, n = 1) => host === 'Core' ? core(startPage(), n) : saving(t, 0, n);

  for (const at of [2, 3]) {
    test(host + ' two Undo presses restore both steps with write ' + at + ' pending', async t => {
      const keys = await hold(t, at);
      move(keys);
      await setImmediate();
      move(keys);
      if (at === 3) await setImmediate();
      undo(keys);
      undo(keys);
      waits(keys, host, at === 2 ? /Undo 2 after saving/ : /Undo after saving/);
      await finish(keys);
      assert.deepEqual(keys.el.section, keys.page);
      assert.deepEqual(steps(keys), ['move', 'move', 'undo', 'undo']);
    });
  }

  test(host + ' Undo, Redo and Undo keep their order across a pending move', async t => {
    const keys = await hold(t);
    move(keys);
    undo(keys);
    redo(keys);
    waits(keys, host, /Redo.*after saving/);
    undo(keys);
    await finish(keys);
    assert.deepEqual(keys.el.section, keys.page);
    assert.deepEqual(steps(keys), ['move', 'undo', 'redo', 'undo']);
  });

  test(host + ' accepts the opposite shortcut during a direct Redo write', async t => {
    const keys = await hold(t, 3);
    move(keys);
    await setImmediate();
    undo(keys);
    await setImmediate();
    redo(keys);
    undo(keys);
    await finish(keys);
    assert.deepEqual(keys.el.section, keys.page);
    assert.deepEqual(steps(keys), ['move', 'undo', 'redo', 'undo']);
  });

  test(host + ' Escape cancels only requests still waiting, including mixed history', async t => {
    const keys = await hold(t);
    move(keys);
    undo(keys);
    redo(keys);
    keys.key('Escape');
    waits(keys, host, /cancelled.*undo.*redo/i);
    await finish(keys);
    assert.deepEqual(steps(keys), host === 'Core' ? ['move'] : ['move', 'undo', 'redo']);
    assert.equal(order(keys), 'p1,h1,img,a1');
  });

  test(host + ' holding Undo through nine repeats submits only one inverse', async t => {
    const keys = await hold(t, 6);
    for (const dir of ['Down', 'Down', 'Down', 'Up', 'Up']) {
      move(keys, dir);
      await setImmediate();
    }
    const before = keys.el.section;
    move(keys, 'Up');
    undo(keys);
    for (let i = 0; i < 9; i++) assert.ok(keys.key('z', { metaKey: true, repeat: true }));
    await finish(keys);
    assert.deepEqual(keys.el.section, before);
    assert.deepEqual(steps(keys).slice(6), ['undo']);
  });

  test(host + ' also accepts Undo while a resize is being saved', async t => {
    const keys = await hold(t);
    assert.ok(keys.key('ArrowLeft', { altKey: true, shiftKey: true }));
    keys.release();
    undo(keys);
    await finish(keys);
    assert.deepEqual(keys.el.section, keys.page);
    assert.deepEqual(steps(keys), ['move', 'undo']);
  });

  test(host + ' Escape on the toolbar leaves the Undo in flight and cancels the next one', async t => {
    const keys = await hold(t, 3);
    move(keys);
    await setImmediate();
    move(keys);
    await setImmediate();
    undo(keys);
    const button = /** @type {HTMLElement} */ (keys.el.querySelector('[aria-label="Undo"]').childNodes[0]);
    dispatchFrom(button, 'click');
    waits(keys, host, /Undo after saving/);
    dispatchFrom(button, 'keydown', { key: 'Escape' });
    waits(keys, host, /cancelled.*Undo/i);
    await finish(keys);
    assert.deepEqual(steps(keys), ['move', 'move', 'undo', ...host === 'Core' ? [] : ['undo']]);
    assert.equal(order(keys), host === 'Core' ? 'p1,h1,img,a1' : 'h1,p1,img,a1');
  });

  test(host + ' the toolbar queues Redo behind a promised Undo', async t => {
    const keys = await hold(t);
    move(keys);
    undo(keys);
    const button = /** @type {HTMLElement} */ (keys.el.querySelector('[aria-label="Redo"]').childNodes[0]);
    assert.equal(button.hasAttribute('data-disabled'), false);
    dispatchFrom(button, 'click');
    await finish(keys);
    assert.deepEqual(steps(keys), ['move', 'undo', 'redo']);
    assert.equal(order(keys), 'p1,h1,img,a1');
  });
}

test('a failed PUT after Undo leaves the undone page as the unsaved draft', async t => {
  const keys = await saving(t, 2);
  move(keys);
  undo(keys);
  await finish(keys);
  assert.equal(keys.puts.length, 2);
  assert.deepEqual(keys.el.section, keys.page);
  assert.ok(keys.el.hasAttribute('draft-unsaved'));
  assert.doesNotMatch(keys.message(), /not been undone/i);
});

test('Core refusal of the queued Undo announces the server reason and keeps the accepted move', async () => {
  const keys = core(startPage(), 1, 2);
  move(keys);
  undo(keys);
  await finish(keys);
  assert.equal(order(keys), 'p1,h1,img,a1');
  assert.equal(keys.details('error')[0].message, 'Declined write 2');
  assert.match(keys.message(), /Declined write 2/);
});

test('Core refusal of the second move explains both cancelled Undo requests', async () => {
  const keys = core(startPage(), 2, 2);
  move(keys);
  await setImmediate();
  move(keys);
  undo(keys);
  undo(keys);
  await finish(keys);
  assert.equal(order(keys), 'p1,h1,img,a1');
  assert.match(keys.message(), /Declined write 2.*2.*Undo/i);
  assert.equal(keys.calls.length, 2);
});

test('a revision given while a move waits: the queued Undo takes it back by what the app answered', async () => {
  const keys = core();
  move(keys);
  undo(keys);
  keys.el.rev = '9';
  assert.match(keys.message(), /Undo after saving/);
  await finish(keys);
  assert.deepEqual(keys.calls.map((call) => call.fence.ifRev), ['0', '2'], 'never by the given revision');
  assert.deepEqual(steps(keys), ['move', 'undo']);
  assert.deepEqual(keys.el.section, keys.page);
  assert.doesNotMatch(keys.message(), /after saving/);
});

test('a failed PUT after Undo and Redo leaves both in the unsaved draft', async t => {
  const keys = await saving(t, 2);
  move(keys);
  undo(keys);
  redo(keys);
  await finish(keys);
  assert.equal(keys.puts.length, 2, 'one save takes both');
  assert.ok(keys.el.hasAttribute('draft-unsaved'));
  assert.equal(order(keys), 'p1,h1,img,a1');
});

test('a nested Undo during local acceptance publishes both batches before returning', () => {
  const page = startPage();
  const { el, details } = mount({ frame: 'wide' }, page);
  const keys = keyboard(el);
  move(keys);
  move(keys);
  el.addEventListener('bp-agility:ops', () => el.undo(), { once: true });
  assert.ok(el.undo());
  assert.deepEqual(details('ops').map(batch => batch.history ?? 'move'), ['move', 'move', 'undo', 'undo']);
  assert.deepEqual(el.section, page);
  assert.doesNotMatch(keys.message(), /after saving/i);
});
