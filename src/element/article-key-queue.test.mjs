import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { core, keyboard, saving } from './article-key-harness.mjs';
import { mount } from './embed-harness.mjs';

const cases = [
  { keys: ['Down', 'Down'], order: 'p1,img,h1,a1', area: [6, 5, 9, 21] },
  { keys: ['Down', 'Right'], order: 'p1,h1,img,a1', area: [3, 6, 6, 22] },
  { keys: ['Right', 'Down', 'Down'], order: 'p1,img,h1,a1', area: [6, 6, 9, 22] },
];

for (const { keys, order, area } of cases) {
  for (const host of ['standalone', 'Core 0.2']) {
    test(host + ' queues Alt+' + keys.join(' then ') + ' until the first write finishes', async t => {
      const state = host === 'standalone' ? await saving(t) : core();
      const { el, page, press, release, finish, details } = state;
      const writes = 'puts' in state ? state.puts : state.calls;
      const handled = keys.map(press);
      release();
      assert.equal(writes.length, 1);
      finish();
      await setImmediate();
      assert.equal(el.section.blocks.map(b => b.id).join(), order);
      assert.deepEqual(el.section.layout.frames.wide.places.h1.area, area);
      const start = order === 'p1,h1,img,a1' ? 4 : 10;
      assert.deepEqual(el.section.layout.frames.compact.places.h1.area, [start, 1, start + 2, 9]);
      assert.deepEqual(el.section.layout.frames.compact.pin, page.layout.frames.compact.pin);
      assert.ok(handled.every(Boolean));
      assert.equal(writes.length, 2);
      if ('puts' in state) {
        assert.deepEqual(state.puts[1].section, el.section);
        assert.equal(state.puts[1].rev, '2');
      } else {
        assert.equal(state.calls[1].fence.ifRev, '2');
        for (const op of state.calls[1].ops) assert.equal(op.ifRev, '2');
      }
      assert.deepEqual(details('error'), []);
      assert.ok(el.undo());
      await setImmediate();
      assert.deepEqual(el.section, page);
      assert.equal(el.undo(), false);
    });
  }
}

test('a queued run keeps all directions, stops on a replacement and never writes to the new page', async () => {
  const { el, press, release, calls, finish } = core();
  for (const key of ['Down', 'Down', 'Up', 'Right']) assert.ok(press(key));
  release();
  const replacement = startPage();
  replacement.blocks[0].heading = 'New page';
  el.section = replacement;
  finish();
  await setImmediate();
  assert.deepEqual(el.section, replacement);
  assert.equal(calls.length, 1);
  assert.equal(el.undo(), false);
});

test('contract rolls back the painted nudge when a combined Core move is superseded', async () => {
  const { el, page, press, release, area, finish, details } = core();
  press('Right');
  assert.equal(area(), '1,6,4,22');
  press('Down');
  release();
  el.setAttribute('contract', '0.1');
  finish();
  await setImmediate();
  assert.deepEqual(el.section, page);
  assert.equal(area(), '1,5,4,21');
  assert.deepEqual(details('ops'), []);
  assert.equal(el.undo(), false);
});

for (const given of ['rev', 'fieldRevs']) for (const answer of ['yes', 'no']) {
  test(`${given} given while a combined Core move waits: the move ends by the app's ${answer}`, async () => {
    const { el, page, press, release, area, finish, details, calls } = core(startPage(), 1, answer === 'no' ? 1 : 0);
    press('Right');
    press('Down');
    release();
    if (given === 'rev') el.rev = '87'; else el.fieldRevs = { title: '87' };
    finish();
    await setImmediate();
    assert.equal(calls.length, 1, 'the app is asked once');
    if (answer === 'no') {
      assert.deepEqual(el.section, page);
      assert.equal(area(), '1,5,4,21');
      assert.deepEqual(details('ops'), []);
      assert.equal(el.undo(), false);
      assert.deepEqual([el.rev, el.fieldRevs], given === 'rev' ? ['87', {}] : ['0', { title: '87' }]);
      return;
    }
    assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [3, 6, 6, 22]);
    assert.equal(area(), '3,6,6,22');
    assert.equal(details('ops').length, 1);
    assert.equal(el.rev, '2', 'by what the app answered');
    assert.ok(el.undo());
    await setImmediate();
    assert.deepEqual(el.section, page);
  });
}

test('the top boundary describes reading order when the first block is in row 4', () => {
  const page = startPage();
  for (const place of Object.values(page.layout.frames.wide.places)) {
    place.area[0] += 3;
    place.area[2] += 3;
  }
  const { el, details } = mount({ frame: 'wide' }, page);
  const { press, message } = keyboard(el);
  assert.ok(press('Up'));
  assert.match(message(), /first block/i);
  assert.doesNotMatch(message(), /row 1/);
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, page);
});

test('all queued keys replay in order with the accepted Core fences, even after Alt was released', async () => {
  const { el, page, calls, press, release, finish } = core();
  for (const key of ['Down', 'Down', 'Right', 'Up', 'Down']) assert.ok(press(key));
  release();
  assert.equal(calls.length, 1);
  finish();
  await setImmediate();
  assert.deepEqual(calls.map(call => call.fence.ifRev), ['0', '2', '3', '4', '5']);
  assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [6, 6, 9, 22]);
  assert.equal(el.section.blocks[2].id, 'h1');
  assert.ok(el.undo());
  await setImmediate();
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
});

test('releasing Alt between two moves keeps two independent undo steps', () => {
  const page = startPage();
  const { el } = mount({ frame: 'wide' }, page);
  const { press, release } = keyboard(el);
  press('Down');
  release();
  const middle = el.section;
  press('Down');
  release();
  assert.ok(el.undo());
  assert.deepEqual(el.section, middle);
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('Core refusal drops the waiting keys and only announces the refusal', async () => {
  const page = startPage();
  const { el } = mount({ frame: 'wide', contract: '0.2' }, page);
  const { press, release, message } = keyboard(el);
  let count = 0;
  el.accept = async () => { count++; throw new Error('Declined by reviewer'); };
  assert.ok(press('Down'));
  assert.ok(press('Down'));
  release();
  await setImmediate();
  assert.equal(count, 1);
  assert.deepEqual(el.section, page);
  assert.equal(el.undo(), false);
  assert.match(message(), /Declined by reviewer/);
  assert.doesNotMatch(message(), /Moved|Block 3/);
});
