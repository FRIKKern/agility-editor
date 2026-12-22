import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { core, keyboard, saving } from './article-key-harness.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const order = el => el.section.blocks.map(b => b.id).join();
const once = 'p1,h1,img,a1';

const ACTIONS = ['Cmd+Z', 'Ctrl+Z', 'Undo', 'Undo button', 'Escape'];
for (const action of ACTIONS) {
  test('Core 0.2 ' + action + ' cancels the waiting move while the first write finishes', async () => {
    const { el, press, release, finish, key, page, calls } = core();
    press('Down');
    press('Down');
    release();
    const button = /** @type {HTMLElement} */ (el.querySelector('[aria-label="Undo"]').childNodes[0]);
    assert.match(button.title, /cancel waiting moves/i);
    if (action === 'Undo button') {
      assert.equal(button.hasAttribute('data-disabled'), false);
      dispatchFrom(button, 'click');
    } else if (action === 'Undo') assert.ok(el.undo());
    else if (action === 'Escape') assert.ok(key('Escape'));
    else assert.ok(key('z', { metaKey: action === 'Cmd+Z', ctrlKey: action === 'Ctrl+Z' }));
    finish();
    await setImmediate();
    assert.equal(order(el), once);
    assert.equal(calls.length, 1);
    assert.doesNotMatch(button.title, /waiting|after saving/i);
    assert.ok(el.undo());
    await setImmediate();
    assert.deepEqual(el.section, page);
  });
}

// Agility's own page has no waiting moves: each is on the page at once, and so is an Undo of them.
for (const action of ACTIONS) {
  test('standalone ' + action + ' during a save finds both moves on the page', async t => {
    const { el, press, release, finish, key, page, puts } = await saving(t);
    press('Down');
    press('Down');
    release();
    const button = /** @type {HTMLElement} */ (el.querySelector('[aria-label="Undo"]').childNodes[0]);
    const both = 'p1,img,h1,a1';
    assert.equal(order(el), both);
    assert.doesNotMatch(button.title, /waiting|after saving/i);
    if (action === 'Undo button') dispatchFrom(button, 'click');
    else if (action === 'Undo') assert.ok(el.undo());
    else if (action === 'Escape') key('Escape');
    else assert.ok(key('z', { metaKey: action === 'Cmd+Z', ctrlKey: action === 'Ctrl+Z' }));
    const now = el.section;
    if (action === 'Escape') assert.equal(order(el), both, 'Escape takes nothing back');
    else assert.deepEqual(now, page, 'one Undo for one run of keys');
    finish();
    await setImmediate();
    assert.deepEqual(el.section, now, 'the answer changes nothing');
    assert.deepEqual(puts.map(write => write.rev), ['1', '2']);
    assert.deepEqual(puts[1].section, now);
  });
}

for (const host of ['standalone', 'Core 0.2']) {
  test(host + ' Undo with no waiting move runs after acceptance, on the saved revision', async t => {
    const state = host === 'standalone' ? await saving(t) : core();
    const { el, press, release, finish, page } = state;
    press('Down');
    release();
    assert.ok(el.undo());
    finish();
    await setImmediate();
    assert.deepEqual(el.section, page);
    if ('puts' in state) assert.deepEqual(state.puts.map(write => write.rev), ['1', '2']);
    else assert.deepEqual(state.calls.map(call => call.fence.ifRev), ['0', '2']);
    assert.ok(el.canRedo());
  });

  for (const end of ['release', 'idle']) {
    test(host + ' accepts Down during the horizontal save after ' + end, async t => {
      const { el, press, release, finish, page } = host === 'standalone' ? await saving(t) : core();
      t.mock.timers.enable({ apis: ['setTimeout'] });
      press('Right');
      if (end === 'idle') t.mock.timers.tick(650);
      else release();
      assert.ok(press('Down'));
      release();
      finish();
      await setImmediate();
      assert.equal(order(el), once);
      assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [3, 6, 6, 22]);
      assert.deepEqual(el.section.layout.frames.compact.places.h1.area, [4, 1, 6, 9]);
      assert.deepEqual(el.section.layout.frames.compact.pin, page.layout.frames.compact.pin);
      assert.ok(el.undo());
      await setImmediate();
      assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [1, 6, 4, 22]);
      assert.ok(el.undo());
      await setImmediate();
      assert.deepEqual(el.section, page);
    });
  }
}

for (const reason of ['focusout', 'blur', 'visibilitychange', 'click', 'idle']) {
  test(reason + ' ends the held undo group even when the Alt keyup is lost', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { el, doc } = mount({ frame: 'wide' }, startPage());
    const target = new EventTarget();
    const events = reason === 'blur' ? doc.defaultView : doc;
    Object.assign(events, {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    });
    const { press, release, node } = keyboard(el);
    press('Down');
    const middle = el.section;
    if (reason === 'idle') t.mock.timers.tick(650);
    else if (reason === 'click') el.focusBlock('h1');
    else if (reason === 'focusout') dispatchFrom(node(), 'focusout', { relatedTarget: null });
    else target.dispatchEvent(new Event(reason));
    press('Down');
    release();
    assert.equal(order(el), 'p1,img,h1,a1');
    assert.ok(el.undo());
    assert.deepEqual(el.section, middle);
  });
}

test('an idle pause after a horizontal nudge changes the undo group, not the vertical destination', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const move = (pause) => {
    const { el } = mount({ frame: 'wide' }, startPage());
    const { press, release } = keyboard(el);
    press('Right');
    if (pause) t.mock.timers.tick(650);
    press('Down');
    release();
    return el.section;
  };
  assert.deepEqual(move(true), move(false));
});

test('the normal Undo button and label return after a Core refusal', async () => {
  const { el } = mount({ frame: 'wide', contract: '0.2' }, startPage());
  el.accept = async () => { throw new Error('Declined'); };
  const { press, release } = keyboard(el);
  press('Down');
  press('Down');
  release();
  await setImmediate();
  const undo = /** @type {HTMLElement} */ (el.querySelector('[aria-label="Undo"]').childNodes[0]);
  assert.ok(undo.hasAttribute('data-disabled'));
  assert.doesNotMatch(undo.title, /waiting|after saving/i);
});

test('Core focus loss separates the next gesture even while its predecessor is being accepted', async () => {
  const { el, press, release, finish, node } = core();
  press('Down');
  dispatchFrom(node(), 'focusout', { relatedTarget: null });
  press('Down');
  release();
  finish();
  await setImmediate();
  assert.equal(order(el), 'p1,img,h1,a1');
  assert.ok(el.undo());
  await setImmediate();
  assert.equal(order(el), once);
});

test('a deliberate host read-only lock never opens an article queue', () => {
  const { el, details } = mount({ frame: 'wide' }, startPage());
  const { press, release } = keyboard(el);
  el.readOnly = true;
  assert.equal(press('Down'), false);
  assert.equal(el.undo(), false);
  release();
  el.readOnly = false;
  assert.deepEqual(el.section, startPage());
  assert.deepEqual(details('ops'), []);
});

test('Undo during a standalone PUT that fails stays done, and the next save stores it', async t => {
  const { el, puts, page, press, release, finish } = await saving(t, 1);
  press('Right');
  release();
  assert.ok(press('Down'));
  release();
  assert.ok(el.undo(), 'the Down');
  assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [1, 6, 4, 22]);
  assert.ok(el.undo(), 'the Right');
  finish();
  await setImmediate();
  assert.equal(puts.length, 1, 'nothing is sent again by itself');
  assert.equal(el.hasAttribute('draft-unsaved'), true);
  assert.deepEqual(el.section, page);
  assert.ok(el.redo());
  await setImmediate();
  assert.deepEqual([puts.length, el.hasAttribute('draft-unsaved')], [2, false]);
  assert.deepEqual(puts[1].section, el.section);
});

test('a superseded Core move drops its deferred Undo without touching the replacement', async () => {
  const { el, press, release, finish, calls } = core();
  press('Down');
  release();
  assert.ok(el.undo());
  const replacement = startPage();
  replacement.blocks[0].heading = 'Another document';
  el.section = replacement;
  finish();
  await setImmediate();
  assert.deepEqual(el.section, replacement);
  assert.equal(calls.length, 1);
  assert.equal(el.undo(), false);
});
