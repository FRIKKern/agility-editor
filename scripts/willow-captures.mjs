// Standalone Chrome proof. The optional evidence folder is outside the checkout.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openEditor, EDITOR, until } from '../test-support/dev-editor-tab.mjs';
import { keyboard, MOD, PAINT } from './lib/keyboard-journey.mjs';
import { checkRepeat } from './lib/willow-repeat.mjs';
import { checkTouch } from './lib/willow-touch.mjs';

const photos = process.env.AGILITY_EVIDENCE_DIR;
const canvas = '[data-slot=agility-canvas]';
const story = '[data-block-id=story]';
const row = canvas + ' [data-passage] p';
const cuts = '[data-cut="2"]';
const title = '[data-block-id=h1]';
const chip = '[data-willow-drag=join]';
const moving = '[data-block-id^=passage-]';
const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const rects = `[...document.querySelectorAll('${row}')].map(p => {
  const { x, y, width, height } = p.getBoundingClientRect(); return [x, y, width, height];
})`;

async function page(t, width) {
  process.env.AGILITY_WILLOW = '1';
  const tab = await openEditor(t, width, 'light', undefined, photos);
  const { evaluate, send } = tab;
  await evaluate('document.fonts.ready.then(() => true)');
  await evaluate(PAINT);
  const box = selector => evaluate(`${q(selector)}.getBoundingClientRect().toJSON()`);
  const mouse = (type, x, y, buttons = 1) => send('Input.dispatchMouseEvent',
    { type, x, y, buttons, button: buttons || type === 'mouseReleased' ? 'left' : 'none', clickCount: 1 });
  const move = (x, y) => mouse('mouseMoved', x, y);
  const up = (x, y) => mouse('mouseReleased', x, y, 0);
  const down = async (x, y) => { await mouse('mouseMoved', x, y, 0); await mouse('mousePressed', x, y); };
  const saved = async rev => {
    await until(() => evaluate(`${EDITOR}.rev === '${rev}' && !${EDITOR}.readOnly`), 'save ' + rev);
    await evaluate(PAINT);
    const draft = await tab.draft();
    assert.equal(draft.rev, String(rev));
    assert.deepEqual(await evaluate(EDITOR + '.section'), draft.section);
    return draft.section;
  };
  const reload = async () => {
    const start = await evaluate('performance.timeOrigin');
    await send('Page.reload', {});
    await until(() => evaluate('performance.timeOrigin !== ' + start).catch(() => false), 'reload');
    await tab.ready();
    await evaluate('document.fonts.ready.then(() => true)');
    await evaluate(PAINT);
  };
  return { ...tab, ...keyboard(send), box, down, move, up, mouse, saved, reload };
}

test('390 × 900 · unobstructed canvas with one heading editor', async t => {
  const tab = await page(t, 390);
  const { evaluate, box, click, press, shot } = tab;
  assert.equal(await evaluate(q('[data-slot=agility-bar]') + '.offsetHeight'), 0);
  await shot('willow-open');
  await click(title);
  await press('Enter');
  await evaluate(PAINT);
  assert.equal(await evaluate('document.querySelectorAll("textarea").length'), 1);
  const frame = await box(canvas), bar = await box('[data-slot=agility-bar]');
  const height = Math.min(frame.bottom, 900) - Math.max(0, frame.top, bar.bottom);
  assert.equal(await evaluate(q('.inspector') + '.offsetHeight'), 0);
  assert.ok((await box('header .brand')).right < bar.left, 'the writing bar clears the brand');
  assert.equal(frame.width, 390);
  assert.equal(height, 828);
  t.diagnostic(JSON.stringify({ height, percent: height / 9, frame, bar }));
  await shot('willow-writing');
  await press('Escape');
  await tab.type('Hello');
  assert.match(await evaluate('document.activeElement.value'), /Hello/);
  await press('z', MOD);
  const restored = await tab.saved(3);
  assert.equal(restored.blocks.find(b => b.id === 'h1').heading, 'A slower north.');
  await press('Z', MOD | 8);
  const edited = await tab.saved(4);
  assert.match(edited.blocks.find(b => b.id === 'h1').heading, /Hello/);
});

test('1280 · Vikja writing, cut, columns, near misses, preview, join and saved history', async t => {
  const tab = await page(t, 1280);
  const { evaluate, box, click, press, type, shot, saved, down, move, up, mouse, reload, send } = tab;
  let rev = 1;
  const history = async (redo = false) => {
    await press(redo ? 'Z' : 'z', MOD | (redo ? 8 : 0));
    return saved(++rev);
  };
  const count = () => evaluate(`document.querySelectorAll('${canvas} [data-passage]').length`);
  const words = () => evaluate(`[...document.querySelectorAll('${row}')].map(p => p.textContent)`);
  const marks = async () => {
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('${row} strong')].map(s=>s.textContent)`),
      ['twelve rooms', 'Breakfast']);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('${row} a')]
      .map(a=>[a.textContent, a.getAttribute('href')])`), [['walk to the quay', '#visit']]);
  };
  await shot('willow-open');
  await click(title);
  await press('Enter');
  await type(' Welcome.');
  await press('Enter');
  await saved(++rev);
  assert.match(await evaluate(q(title + ' h1') + '.textContent'), /Welcome\.$/);
  await history();
  await evaluate(`${q(story)}.scrollIntoView({block:'center'})`);
  await evaluate(PAINT);
  const before = await evaluate(rects);
  await evaluate(q(cuts + ' [data-slot=button]') + '.focus()');
  assert.equal(await evaluate(`getComputedStyle(${q(cuts)}).opacity`), '1');
  assert.deepEqual(await evaluate(rects), before);
  await evaluate('document.activeElement.blur()');
  await mouse('mouseMoved', before[2][0] + 80, before[2][1] - 12, 0);
  await evaluate(PAINT);

  assert.equal(await evaluate(`getComputedStyle(${q(cuts)}).opacity`), '1');
  assert.deepEqual(await evaluate(rects), before);
  await shot('willow-scissors');
  await click(cuts + ' [data-slot=button]');
  await saved(++rev);
  assert.deepEqual(await evaluate(rects), before, 'zero shift across split');
  assert.equal(await count(), 2);
  t.diagnostic('Paragraph rectangles before hover and after split ' + JSON.stringify(before));
  await shot('willow-split');
  const a = await box(story), b = await box(moving);
  await down(b.x + 90, b.y + 14);
  await move(a.right - 45, a.y + 32);
  await shot('willow-side');
  await up(a.right - 45, a.y + 32);
  await saved(++rev);
  const left = await box(story), right = await box(moving);
  assert.ok(left.right < right.left && left.top === right.top);
  await shot('willow-columns');
  // Click the selected passage to place a caret, then replace a word with ordinary keyboard input.
  await down(right.x + 45, right.y + 16);
  await up(right.x + 45, right.y + 16);
  assert.equal(await evaluate('document.activeElement.matches("textarea")'), true);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'End', windowsVirtualKeyCode: 35,
    commands: ['MoveToEndOfDocument'] });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', windowsVirtualKeyCode: 35 });
  const boxText = 'document.activeElement.value';
  const text = await evaluate(boxText);
  assert.match(text, /starts at eight/);
  const end = text.indexOf('eight') + 5;
  const shift = Array(5).fill('MoveLeftAndModifySelection');
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowLeft', windowsVirtualKeyCode: 37,
    commands: [...Array(text.length - end).fill('MoveLeft'), ...shift] });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  assert.equal(await evaluate('(() => { const b = document.activeElement; '
    + 'return b.value.slice(b.selectionStart, b.selectionEnd) })()'), 'eight');
  await type('nine');
  await click('[data-finish] [data-slot=button]');
  const pair = await saved(++rev);
  const order = await words();
  assert.match(order[2], /starts at nine/);
  await marks();
  const approach = async (before = false) => {
    const r = await box(moving), l = await box(story);
    await down(r.x + 45, r.y + 16);
    await move(l.right - 24, before ? l.top + 35 : l.bottom - 35);
    assert.equal(await evaluate(q(chip) + '.textContent'), before ? 'Join before' : 'Join after');
    return box(chip);
  };
  const first = await approach(true);
  await move(first.left + first.width / 2, first.top + first.height / 2);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-willow-drag=order] p')]
    .map(p => p.textContent)`), [...order.slice(2), ...order.slice(0, 2)]);
  await shot('willow-before');
  await press('Escape');
  await up(first.left + first.width / 2, first.top + first.height / 2);
  assert.deepEqual(await saved(rev), pair);
  const y0 = await evaluate('scrollY');
  for (const mode of ['through', 'near', 'escape', 'join']) {
    if (mode === 'escape') {
      await evaluate('scrollTo(0,0)');
      await evaluate(PAINT);
    }
    const pill = await approach();
    const x = pill.left + pill.width / 2, y = pill.top + pill.height / 2;
    if (mode === 'join') await shot('willow-offer');
    if (mode === 'near') { await move(x, pill.bottom + 3); await up(x, pill.bottom + 3); }
    else {
      await move(x, y);
      assert.equal(await evaluate(q(chip) + '.textContent'), 'Release to join');
      const preview = await evaluate(`[...document.querySelectorAll('[data-willow-drag=order] p')]
        .map(p => p.textContent)`);
      assert.deepEqual(preview, order);
      if (mode === 'join') {
        const projected = await box('[data-willow-drag=order]');
        assert.ok(projected.bottom <= (await box('[data-block-id=directions]')).top);
        await shot('willow-preview');
        await up(x, y);
        break;
      }
      if (mode === 'escape') {
        const projected = await box('[data-willow-drag=order]');
        assert.equal(await evaluate('scrollY'), 0);
        assert.ok(projected.top >= 0 && projected.bottom <= Math.min(900, pill.top));
        assert.ok(pill.bottom < (await box('[data-block-id=directions]')).top);
        t.diagnostic('Unscrolled Join preview bottom ' + projected.bottom);
        await shot('willow-unscrolled');
        await press('Escape');
        await up(x, y);
        await evaluate('scrollTo(0,' + y0 + ')');
      }
      else { await move(pill.left - 15, y); await up(pill.left - 15, y); }
    }
    await evaluate(PAINT);
    assert.equal(await count(), 2);
    assert.deepEqual(await saved(rev), pair);
    await shot('willow-' + mode);
  }
  const joined = await saved(++rev);
  assert.equal(await count(), 1);
  assert.deepEqual(await words(), order);
  await marks();
  await shot('willow-joined');
  await press('Enter');
  await type(' Come in.');
  await press('Enter', MOD);
  const typed = await saved(++rev);
  assert.match((await words())[0], /Come in\.$/);
  assert.deepEqual(await history(), joined);
  assert.deepEqual(await history(), pair);
  await shot('willow-undone');
  assert.deepEqual(await history(true), joined);
  assert.deepEqual(await history(true), typed);
  await reload();
  assert.deepEqual(await saved(rev), typed);
  assert.deepEqual(await history(), joined);
  assert.deepEqual(await history(), pair);
  await marks();
  await shot('willow-reload-undo');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: false });
  await reload();
  assert.deepEqual(await saved(rev), pair);
  assert.deepEqual(await words(), order);
  assert.ok((await box(story)).bottom <= (await box(moving)).top);
  await evaluate(`${q(story)}.scrollIntoView({block:'center'})`);
  await shot('phone-reading');
  assert.deepEqual(await history(true), joined);
  assert.deepEqual(await history(true), typed);
  await reload();
  assert.deepEqual(await history(), joined);
  assert.deepEqual(await history(), pair);
  await marks();
  await shot('phone-restored');
});

test('390 × 900 · touch scrolling leaves the draft intact', async t => checkTouch(t, await page(t, 390)));

test('390 × 900 · quick repeat taps keep the caret and accept typing', async t =>
  checkRepeat(t, await page(t, 390), 390));

test('1280 · double-click keeps the caret and accepts typing', async t =>
  checkRepeat(t, await page(t, 1280), 1280));
