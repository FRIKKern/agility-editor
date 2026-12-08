import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from './chrome-harness.mjs';

const HERO = '[data-block-id="hero"]';
const FIGURE = '[data-block-id="figure"]';
const WIDTH = '[data-resize="e"][role="slider"][aria-label="Figure width"]';
const UNDO = 'ui-button [data-slot="button"]';
const SECTION = {
  type: 'section', id: 's',
  blocks: [{ type: 'heading', id: 'hero', label: 'Hero' }, { type: 'figure', id: 'figure', label: 'Figure' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
    wide: { cols: 12, ref: true, places: { hero: { area: [1, 2, 4, 6] }, figure: { area: [5, 4, 8, 8] } } },
    compact: { cols: 8, places: { hero: { area: [1, 1, 3, 7] }, figure: { area: [3, 1, 6, 8] } } },
  } },
};
const { places } = SECTION.layout.frames.wide;
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('pointer arrangement in headless Chrome', { skip }, () => {
  const port = 15500 + (process.pid % 500);
  let pid, srv, tab;

  before(async () => {
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port);
    srv = await startServer();
    tab = await openTab(port);
    await tab.send('Page.enable');
    await tab.send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Page.navigate', { url: srv.url });
    await tab.evaluate(`Promise.all(['bp-agility', 'ui-button', 'ui-segmented-control']
      .map((tag) => customElements.whenDefined(tag)))`);
  });

  after(async () => {
    if (tab) await tab.close();
    if (srv) await srv.close();
    if (!pid) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { /* gone */ }
    for (let i = 0; i < 50 && await chromeUp(port); i++) await new Promise((r) => setTimeout(r, 100));
    rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  });

  const mount = (readOnly = false, section = SECTION) => tab.evaluate(`(() => {
    const el = document.createElement('bp-agility'), events = [];
    el.readOnly = ${readOnly};
    el.addEventListener('bp-agility:ops', ({ detail }) => events.push(detail));
    document.getElementById('mount').replaceChildren(el);
    el.section = ${JSON.stringify(section)};
    window.editor = { el, events };
  })()`);

  const snap = () => tab.evaluate(`(() => {
    const {el, events} = window.editor;
    const ghost = el.querySelector('[data-slot="agility-ghost"]')?.getBoundingClientRect();
    const canvas = el.querySelector('[data-slot="agility-canvas"]');
    const slider = el.querySelector(${JSON.stringify(WIDTH)});
    return { frames: el.section.layout.frames, selected: el.selected, ghost: ghost?.toJSON() ?? null, events,
      undo: !el.querySelector(${JSON.stringify(UNDO)}).hasAttribute('data-disabled'), rev: el.rev,
      frame: canvas.dataset.frame, sliderVisible: slider.getBoundingClientRect().width > 0,
      width: Number(slider.getAttribute('aria-valuenow')) };
  })()`);

  const origin = (selector) => tab.evaluate(`(() => {
    const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    const canvas = document.querySelector('[data-slot="agility-canvas"]');
    const css = getComputedStyle(canvas);
    const pitch = parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap);
    if (!rect.width || !rect.height) throw new Error('pointer target is hidden');
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, pitch, rect: rect.toJSON() };
  })()`);

  const mouse = (type, p, tracks = 0, modifiers = 0, buttons = 1) => tab.send('Input.dispatchMouseEvent', {
    type, x: p.x + p.pitch * tracks, y: p.y, modifiers, buttons: type === 'mouseReleased' ? 0 : buttons,
    // Chromium checks the move's button field when deciding whether to release mouse capture.
    button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
    ...(type === 'mouseMoved' ? {} : { clickCount: 1 }),
  });
  const press = async (selector) => {
    const p = await origin(selector);
    await mouse('mouseMoved', p, 0, 0, 0);
    await mouse('mousePressed', p);
    return p;
  };
  const drag = async (selector) => {
    const p = await press(selector);
    await mouse('mouseMoved', p, 1);
    return p;
  };
  const assertUnwritten = ({ events, frames, undo, rev }) => {
    assert.deepEqual(events, []);
    assert.deepEqual(frames, SECTION.layout.frames);
    assert.equal(undo, false);
    assert.equal(rev, '0');
  };

  test('J01 selects Hero on a click, moves one track in one operation, and Undo restores its area', async () => {
    await mount();
    await tab.click(HERO);
    const selected = await snap();
    assert.deepEqual(selected.selected, ['hero']);
    assert.equal(selected.ghost, null);
    assertUnwritten(selected);
    const p = await drag(HERO);
    const preview = await snap();
    assert.ok(Math.abs(preview.ghost.x - p.rect.x - p.pitch) < 0.1);
    assert.equal(preview.ghost.width, p.rect.width);
    assertUnwritten(preview);
    await mouse('mouseReleased', p, 1);
    const moved = await snap();
    assert.equal(moved.ghost, null);
    assert.deepEqual(moved.selected, ['hero']);
    assert.deepEqual(moved.frames.wide.places.hero.area, [1, 3, 4, 7]);
    assert.deepEqual(moved.frames.compact, SECTION.layout.frames.compact);
    assert.deepEqual(moved.events, [{ rev: '1', ops: [{ op: 'place', frame: 'wide', section: 's',
      id: 'hero', area: [1, 3, 4, 7], ifRev: '0' }] }]);
    assert.equal(moved.undo, true);
    await tab.click(UNDO);
    const undone = await snap();
    assert.deepEqual(undone.frames.wide.places.hero.area, places.hero.area);
    assert.equal(undone.undo, false);
  });

  test('J03 previews intermediate widths and commits once, with one Undo and one Redo', async () => {
    await mount();
    assert.equal((await snap()).sliderVisible, false);
    await tab.click(FIGURE);
    const selected = await snap();
    assert.deepEqual(selected.selected, ['figure']);
    assert.equal(selected.sliderVisible, true);
    assert.equal(selected.width, 4);
    const p = await press(WIDTH), figure = await origin(FIGURE);
    let lastWidth = figure.rect.width;
    for (const tracks of [0.25, 0.75, 1, 1.5, 2]) {
      await mouse('mouseMoved', p, tracks);
      const preview = await snap();
      assert.ok(preview.ghost.width > lastWidth);
      assert.equal(preview.ghost.x, figure.rect.x);
      assert.equal(preview.width, 4);
      assertUnwritten(preview);
      lastWidth = preview.ghost.width;
    }
    await mouse('mouseReleased', p, 2);
    const resized = await snap();
    assert.equal(resized.ghost, null);
    assert.equal(resized.width, 6);
    assert.deepEqual(resized.frames.wide.places.figure.area, [5, 4, 8, 10]);
    assert.deepEqual(resized.events, [{ rev: '1', ops: [{ op: 'place', frame: 'wide', section: 's',
      id: 'figure', area: [5, 4, 8, 10], ifRev: '0' }] }]);
    await tab.click(UNDO);
    const undone = await snap();
    assert.deepEqual(undone.frames.wide.places.figure.area, places.figure.area);
    assert.equal(undone.undo, false);
    await tab.click(FIGURE);
    const key = { key: 'Z', code: 'KeyZ', modifiers: 10 }; // Ctrl+Shift
    await tab.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
    await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    const redone = await snap();
    assert.deepEqual(redone.frames.wide.places.figure.area, [5, 4, 8, 10]);
    assert.equal(redone.events.length, 3);
  });

  test('F2 opens the width slider, Space keeps focus, arrows resize, and Escape returns to the block', async () => {
    await mount();
    await tab.click(FIGURE);
    await tab.key('F2');
    const focus = () => tab.evaluate(`document.activeElement.getAttribute('aria-label')`);
    assert.equal(await focus(), 'Figure width');
    await tab.key(' ', 'Space');
    // Let Chrome update focus after paint.
    await tab.evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.equal(await focus(), 'Figure width');
    assert.equal((await snap()).sliderVisible, true);
    await tab.key('ArrowRight');
    assert.equal(await focus(), 'Figure width');
    await tab.key('ArrowUp');
    assert.equal((await snap()).width, 6);
    await tab.key('Escape');
    assert.equal(await focus(), 'Figure');
  });

  test('Escape aborts a captured mouse move and pointercancel aborts a touch resize', async () => {
    await mount();
    const p = await drag(HERO);
    assert.ok((await snap()).ghost);
    await tab.key('Escape');
    assert.equal((await snap()).ghost, null);
    await mouse('mouseReleased', p, 1);
    assertUnwritten(await snap());

    await tab.click(FIGURE);
    const s = await origin(WIDTH);
    const touch = (type, touchPoints) => tab.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [{ x: s.x, y: s.y }]);
    await touch('touchMove', [{ x: s.x + s.pitch, y: s.y }]);
    assert.ok((await snap()).ghost);
    await touch('touchCancel', []);
    // Chrome can acknowledge touchCancel before dispatching pointercancel.
    const deadline = performance.now() + 250;
    let canceled = await snap();
    while (canceled.ghost && performance.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
      canceled = await snap();
    }
    assert.equal(canceled.ghost, null);
    assertUnwritten(canceled);
  });

  test('readonly blocks new presses and enabling it mid-resize discards the preview', async () => {
    await mount(true);
    const p = await drag(HERO);
    assert.equal((await snap()).ghost, null);
    await mouse('mouseReleased', p, 1);
    await tab.click(FIGURE);
    const ro = await snap();
    assert.deepEqual(ro.selected, ['figure']);
    assert.equal(ro.sliderVisible, false);
    assertUnwritten(ro);

    await tab.evaluate('window.editor.el.readOnly = false');
    const s = await drag(WIDTH);
    assert.ok((await snap()).ghost);
    await tab.evaluate('window.editor.el.readOnly = true');
    const locked = await snap();
    assert.equal(locked.ghost, null);
    assert.equal(locked.sliderVisible, false);
    await mouse('mouseReleased', s, 1);
    assertUnwritten(await snap());
  });

  test('a frame change cancels a drag, and a reentrant frame change invalidates its press', async () => {
    await mount();
    const p = await drag(HERO);
    assert.ok((await snap()).ghost);
    await tab.evaluate('window.editor.el.frame = "compact"');
    assert.equal((await snap()).ghost, null);
    await mouse('mouseReleased', p, 1);
    assertUnwritten(await snap());

    await mount();
    await tab.evaluate(`window.editor.el.addEventListener('bp-agility:select', () => {
      window.editor.el.frame = 'compact';
    }, { once: true })`);
    const stale = await drag(HERO);
    assert.equal((await snap()).ghost, null);
    await mouse('mouseReleased', stale, 1);
    const compact = await snap();
    assert.equal(compact.frame, 'compact');
    assertUnwritten(compact);
  });

  test('a pending drop leaves the model and Undo untouched and prevents a second drag', async () => {
    await mount();
    await tab.evaluate(`(() => {
      const { el } = window.editor;
      el.accept = () => new Promise((resolve) => { window.resolveDrop = resolve; });
    })()`);
    const p = await drag(HERO);
    await mouse('mouseReleased', p, 1);
    const pending = await snap();
    assert.equal(pending.ghost, null);
    assertUnwritten(pending);

    const second = await drag(FIGURE);
    assert.equal((await snap()).ghost, null);
    await mouse('mouseReleased', second, 1);
    await tab.evaluate('window.resolveDrop({ rev: "server-1" })');
    const accepted = await snap();
    assert.equal(accepted.events.length, 1);
    assert.equal(accepted.rev, 'server-1');
    assert.deepEqual(accepted.frames.wide.places.hero.area, [1, 3, 4, 7]);
    assert.deepEqual(accepted.frames.wide.places.figure.area, places.figure.area);
  });
});
