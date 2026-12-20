import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

function keyboard(el) {
  el.focusBlock('h1');
  const node = () => el.querySelector('[data-block-id="h1"]');
  return {
    press: direction => dispatchFrom(node(), 'keydown', { key: 'Arrow' + direction, altKey: true }).defaultPrevented,
    release: () => dispatchFrom(node(), 'keyup', { key: 'Alt', altKey: false }),
    area: () => node().getAttribute('data-area'),
    message: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '',
  };
}

const cases = [
  { keys: ['Down', 'Down'], order: 'p1,img,h1,a1', area: [6, 5, 9, 21] },
  { keys: ['Down', 'Right'], order: 'p1,h1,img,a1', area: [3, 6, 6, 22] },
  { keys: ['Right', 'Down', 'Down'], order: 'p1,img,h1,a1', area: [6, 6, 9, 22] },
];

async function saving(t) {
  const { editor, initial, fetch } = standaloneFixture(t);
  initial.section = startPage();
  const { el, details } = mount({ frame: 'wide' }, initial.section);
  for (const key of ['section', 'rev', 'readOnly']) {
    Object.defineProperty(editor, key, { get: () => el[key], set: value => { el[key] = value; } });
  }
  el.addEventListener('bp-agility:ops', () => editor.dispatchEvent(new Event('bp-agility:ops')));
  await bootStandalone(editor);
  const puts = [];
  let finish;
  fetch.mock.mockImplementation(async (path, options) => {
    assert.equal(path, '/api/draft');
    assert.equal(options.method, 'PUT');
    const body = JSON.parse(options.body);
    puts.push(body);
    if (puts.length === 1) await new Promise(resolve => { finish = resolve; });
    return Response.json({ section: body.section, rev: String(puts.length + 1) });
  });
  return { el, details, page: initial.section, puts, finish: () => finish(), ...keyboard(el) };
}

function core(page = startPage()) {
  const { el, details } = mount({ frame: 'wide', contract: '0.2' }, page);
  const calls = [];
  let finish;
  el.accept = async (ops, fence) => {
    calls.push({ ops, fence });
    if (calls.length === 1) await new Promise(resolve => { finish = resolve; });
    return { rev: String(calls.length + 1), field_revs: {} };
  };
  return { el, details, page, calls, finish: () => finish(), ...keyboard(el) };
}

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
      assert.deepEqual(el.section.layout.frames.compact, page.layout.frames.compact);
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

for (const replace of ['rev', 'fieldRevs', 'contract']) {
  test(replace + ' rolls back the painted nudge when a combined Core move is superseded', async () => {
    const { el, page, press, release, area, finish, details } = core();
    press('Right');
    assert.equal(area(), '1,6,4,22');
    press('Down');
    release();
    if (replace === 'rev') el.rev = '87';
    if (replace === 'fieldRevs') el.fieldRevs = { title: '87' };
    if (replace === 'contract') el.setAttribute('contract', '0.1');
    finish();
    await setImmediate();
    assert.deepEqual(el.section, page);
    assert.equal(area(), '1,5,4,21');
    assert.deepEqual(details('ops'), []);
    assert.equal(el.undo(), false);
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
