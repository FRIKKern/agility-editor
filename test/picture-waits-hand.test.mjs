// A file opens only when the test says so. The editor runs in jsdom with a held save.
import { deepEqual, equal, match, notDeepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { view } from '../test-support/held-saves.mjs';
import { file, pictures } from '../test-support/new-picture.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';
import { picture, url } from '../test-support/picture-panel.mjs';

view.HTMLElement.prototype.scrollIntoView ??= () => {};

async function open(t) {
  const me = pictures(t, await ownPage(t, createM1Page())), { editor, document } = me;
  me.replaces();
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), hand = mouse(view, settled);
  const { getComputedStyle, setTimeout } = view, ticks = [];
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  t.mock.method(view, 'setTimeout', (run, ms, ...more) =>
    ms === 200 ? ticks.push(run) : setTimeout.call(view, run, ms, ...more));
  const look = async () => {
    for (const run of ticks.splice(0)) { run(); await settled(); }
  };
  // Hold decoding and the 200 ms checks separately. Even a very long drag can end in a single turn.
  let reading;
  t.mock.method(view.Image.prototype, 'decode', () => new Promise((done) => reading(done)));
  async function start(replace = false, n = 1) {
    const ready = Promise.withResolvers(), one = file(n + '.png', picture(n));
    reading = ready.resolve;
    editor.focusBlock(replace ? 'img' : 'p1');
    await settled();
    if (replace) {
      const input = document.querySelector('[data-block-type=figure] input[type=file]');
      input.files = [one];
      input.dispatchEvent(new view.Event('change', { bubbles: true }));
    } else {
      const event = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { types: ['Files'], files: [one], getData: () => '' } });
      equal(document.activeElement.dispatchEvent(event), false);
    }
    const done = await ready.promise;
    return async () => { done(); await settled(); };
  }
  async function hold(how, id = 'h1') {
    editor.focusBlock(id);
    await settled();
    if (how === 'lift') {
      await me.key(' ');
      await me.key('ArrowRight');
      ok(canvas.querySelector('[aria-grabbed=true]'));
      return (key) => me.key(key);
    }
    const block = canvas.querySelector(`[data-block-id="${id}"]`), point = placeOf(canvas, id, 1);
    await hand.over(block.firstElementChild, point);
    const drag = how !== 'resize', x = drag ? 148 : 330, y = point.y + 70, to = { x: x + 65, y };
    await hand.down(block.querySelector(drag ? '[data-grip]' : '[data-resize=e]'), { x, y }, { buttons: 1 });
    if (how !== 'press') {
      hand.send(canvas, 'pointermove', { x: x + 20, y }, { buttons: 1 });
      hand.send(canvas, 'pointermove', to, { buttons: 1 });
      ok(canvas.querySelector('[data-slot=agility-ghost]'));
    }
    ok(canvas.hasPointerCapture(1));
    return async (end) => {
      if (end === 'Escape') await me.key(end);
      else if (end === 'blur') view.dispatchEvent(new view.Event('blur'));
      else if (end === 'outside') hand.send(canvas, 'pointerup', { x: -5, y });
      else hand.send(canvas, end, to);
      await settled();
    };
  }
  const held = () => canvas.hasPointerCapture(1) || !!canvas.querySelector('[aria-grabbed=true]');
  return { ...me, held, start, hold, look };
}

const area = (page, id) => page.layout.frames.wide.places[id].area;

for (const [how, end, target] of [
  ['drag', 'pointerup'], ['resize', 'pointerup'], ['lift', ' '], ['lift', 'Escape'],
  ['drag', 'outside'], ['resize', 'blur'], ['drag', 'Escape'], ['resize', 'pointercancel'],
  ['press', 'lostpointercapture'],
  ['drag', 'pointerup', 'img'], ['drag', 'pointercancel', 'img'], ['lift', 'Escape', 'img'],
]) {
  test(`a picture waits for ${how} on ${target ?? 'h1'} until ${end === ' ' ? 'Space' : end}`, async (t) => {
    const me = await open(t), { editor, s } = me, id = target ?? 'h1', start = editor.section;
    const finish = await me.start(!!target), letGo = await me.hold(how, id), held = editor.section;
    if (how === 'lift') notDeepEqual(area(held, id), area(start, id));
    await finish();
    equal(me.held(), true, 'a ready picture must leave the block in hand');
    for (let n = 0; n < 30; n++) await me.look();
    equal(me.held(), true);
    deepEqual(editor.section, held);
    equal(s.waiting(), 0);
    equal(me.asks(), true);
    const note = () => target ? me.document.querySelector('[data-block-type=figure]').textContent : me.bar();
    match(note(), /image is ready.*block/i);
    await letGo(end);
    equal(me.held(), false);
    const released = editor.section;
    if (end === 'pointerup' || end === ' ') notDeepEqual(area(released, id), area(start, id));
    else deepEqual(released, start);
    await me.look();
    await s.settle();
    const added = target ?? me.ids()[2];
    equal(me.block(added).src, url(picture(1)));
    deepEqual(s.page.section, editor.section);
    equal(me.asks(), false);
    equal(note().includes('image is ready'), false);
    editor.undo();
    await s.settle();
    deepEqual(s.page.section, released, 'one Undo takes only the picture');
    if (end === 'pointerup' || end === ' ') {
      editor.undo();
      await s.settle();
      deepEqual(s.page.section, start);
    }
  });
}

for (const change of ['delete', 'replace', 'lock']) {
  test('while a chosen picture waits: ' + change, async (t) => {
    const me = await open(t), { editor, s } = me;
    const finish = await me.start(true);
    await me.hold('resize', change === 'replace' ? 'img' : 'h1');
    await finish();
    equal(me.held(), true, 'a ready picture must leave the block in hand');
    if (change === 'replace') editor.section = createM1Page();
    else if (change === 'lock') editor.readOnly = true;
    else ok(editor.apply({ op: 'remove-block', id: 'img' }));
    await me.look();
    equal(me.held(), false);
    if (change === 'lock') {
      equal(s.waiting(), 0);
      editor.readOnly = false;
      await me.look();
      equal(me.block('img').src, url(picture(1)));
    } else if (change === 'delete') equal(me.block('img'), undefined);
    else {
      deepEqual(editor.section, createM1Page());
      const panel = me.document.querySelector('[data-block-type=figure]');
      equal(panel.textContent.includes('image is ready'), false, 'the old picture no longer waits');
    }
    await s.settle();
    deepEqual(s.page.section, editor.section);
    equal(me.asks(), false);
  });
}

test('from a lift to an open paragraph, the picture waits through both', async (t) => {
  const me = await open(t), finish = await me.start(), letGo = await me.hold('lift');
  await finish();
  equal(me.held(), true, 'a ready picture must leave the block in hand');
  await letGo('Escape');
  await me.write('p1', ' boats', '');
  await me.look();
  match(me.bar(), /finished the text/);
  equal(me.s.waiting(), 0);
  await me.key('Escape');
  await me.look();
  await me.s.settle();
  match(me.block('p1').text, / boats$/);
  equal(me.block(me.ids()[2]).src, url(picture(1)));
  deepEqual(me.s.page.section, me.editor.section);
  equal(me.asks(), false);
});

test('two pastes wait for the same lift and keep their order', async (t) => {
  const me = await open(t), first = await me.start(), second = me.start(false, 2);
  await settled();
  const letGo = await me.hold('lift');
  await first();
  await (await second)();
  equal(me.held(), true, 'a ready picture must leave the block in hand');
  equal(me.s.waiting(), 0);
  await letGo('Escape');
  await me.look();
  await me.s.settle();
  deepEqual(me.s.page.section.blocks.slice(2, 4).map(b => b.src), [url(picture(1)), url(picture(2))]);
  deepEqual(me.s.page.section, me.editor.section);
  equal(me.asks(), false);
});
