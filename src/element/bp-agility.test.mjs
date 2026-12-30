// Headless Chrome tests for <bp-agility>, by hand and by keys: focus and selection (J02), one step for each drag,
// resize and lift, the switch between frames, proof before publishing, and several blocks moved as one.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';
import { takeBlock } from '../../test-support/grip.mjs';

/** CDP's Alt bit: Alt+arrows move a block, plain arrows move focus between blocks. */
const ALT_BIT = 1;
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> in headless Chrome', { skip }, () => {
  /** @type {number} */ let port;
  /** @type {number | null} */ let pid = null;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */ let srv = null;
  /** @type {Awaited<ReturnType<typeof openTab>> | null} */ let tab = null;

  before(async (t) => {
    port = await freePort();
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port, { signal: t.signal });
    srv = await startServer();
    tab = await openTab(port);
    await tab.send('Page.enable');
    await tab.send('Page.bringToFront');
    await tab.send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Page.navigate', { url: srv.url });
    await tab.evaluate(`new Promise((res, rej) => {
      const end = Date.now() + 15000;
      const poll = () => {
        if (customElements.get('bp-agility') && customElements.get('ui-button')
          && customElements.get('ui-segmented-control')) return res(true);
        if (Date.now() > end) return rej(new Error('custom elements did not upgrade'));
        setTimeout(poll, 30);
      };
      poll();
    })`);
  });

  after(async () => {
    try {
      try { await tab?.close(); } finally { await srv?.close(); }
    } finally {
      await stopOwnedChrome(port, pid);
    }
  });

  describe('keys, Undo and frames', () => {
    const SECTION = {
      type: 'section', id: 's1',
      blocks: [
        { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
        { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: {
          wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16], z: 1 },
            img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
          compact: { cols: 8, pin: { by: 'owner', reason: 'figure first on phones' },
            places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
        },
        relations: [{ rel: 'lead', block: 'h1' }],
      },
    };
    const WIDE_ONLY = { ...SECTION, layout: { ...SECTION.layout, frames: { wide: SECTION.layout.frames.wide } } };

    const mount = (
      /** @type {Record<string, any>} */ attrs = { frame: 'wide', skin: 'neutral', scheme: 'light', contract: '0.1' },
      /** @type {any} */ sec = SECTION,
    ) =>
      tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const events = [], el = document.createElement('bp-agility');
        for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) {
          if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, String(v));
        }
        for (const n of ['ready', 'select', 'ops', 'error']) {
          el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
        }
        window.__agility = { el, events };
        root.append(el);
        el.section = ${JSON.stringify(sec)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return events;
      })()`);

    const snap = () => tab.evaluate(`(() => {
      const { el, events } = window.__agility;
      const q = (s) => el.querySelector(s);
      const blocks = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => {
        const cs = getComputedStyle(n);
        return {
          id: n.getAttribute('data-block-id'), role: n.getAttribute('role'), label: n.getAttribute('aria-label'),
          area: n.getAttribute('data-area'), gridRow: n.style.gridRow, gridColumn: n.style.gridColumn,
          selected: n.getAttribute('aria-selected'), dataSelected: n.hasAttribute('data-selected'),
          grabbed: n.getAttribute('aria-grabbed'), line: cs.border, shadow: cs.boxShadow,
        };
      });
      const wide = q('ui-segmented-control-item[value="wide"]');
      const compact = q('ui-segmented-control-item[value="compact"]');
      const undo = q('ui-button [data-slot="button"]');
      const canvas = q('[data-slot="agility-canvas"]');
      return {
        blocks, events, rev: el.rev, frame: el.getAttribute('frame'), skin: el.getAttribute('data-skin'),
        scheme: el.getAttribute('data-color-scheme'), dataReadonly: el.hasAttribute('data-readonly'),
        canvasFrame: canvas.getAttribute('data-frame'), cols: canvas.getAttribute('data-cols'),
        wideChecked: wide.hasAttribute('data-checked'), compactChecked: compact.hasAttribute('data-checked'),
        compactDisabled: compact.hasAttribute('data-disabled'), undoDisabled: undo.hasAttribute('data-disabled'),
        undoRole: undo.getAttribute('role'), undoText: undo.textContent,
        modelWide: el.section.layout.frames.wide.places.h1.area,
        modelCompact: el.section.layout.frames.compact?.places?.h1?.area ?? null,
        modelImg: el.section.layout.frames.wide.places.img.area,
      };
    })()`);

    test('press selects with one thin line, ArrowRight emits { ops, rev }, Undo reverses it', async () => {
      await mount();
      await takeBlock(tab, '[data-block-id="h1"]');
      const s1 = await snap();
      assert.deepEqual(s1.events.filter((e) => e.name === 'select'), [{ name: 'select', detail: { ids: ['h1'] } }]);
      assert.equal(s1.blocks[0].selected, 'true');
      assert.equal(s1.blocks[0].dataSelected, true);
      assert.match(s1.blocks[0].line, /^1px solid rgb\(/);
      assert.equal(s1.blocks[0].shadow, 'none');

      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      const s2 = await snap();
      assert.equal(s2.blocks[0].area, '1,3,5,17');
      assert.equal(s2.undoDisabled, false);
      assert.deepEqual(s2.events.filter((e) => e.name === 'ops'), [{ name: 'ops',
        detail: { ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 5, 17], ifRev: '0' }],
          rev: '1' } }]);

      await tab.click('ui-button [data-slot="button"]');
      const s3 = await snap();
      assert.equal(s3.blocks[0].area, '1,2,5,16');
      assert.equal(s3.undoDisabled, true);
      assert.equal(s3.rev, '2');
      assert.equal(s3.events.filter((e) => e.name === 'ops')[1].detail.rev, '2');
    });

    test('J02: Tab and arrow focus select the focused block so Space and Alt+arrows act on it at once', async () => {
      await mount();
      await tab.key('Tab');
      await tab.key('Tab');
      const s1 = await snap();
      assert.equal(s1.blocks[0].selected, 'true');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      assert.deepEqual((await snap()).modelWide, [1, 3, 5, 17]);

      await tab.key('ArrowDown');
      const s2 = await snap();
      assert.equal(s2.blocks[0].selected, 'false');
      assert.equal(s2.blocks[1].selected, 'true');
      await tab.key('ArrowLeft', 'ArrowLeft', ALT_BIT);
      const s3 = await snap();
      assert.deepEqual(s3.modelWide, [1, 3, 5, 17]);
      assert.deepEqual(s3.modelImg, [1, 13, 12, 24]);
    });

    test('Space lift/drop is one undo step, and enabling readonly aborts a lift cleanly', async () => {
      await mount();
      await tab.chooseBlock('[data-block-id="h1"]');
      await tab.key(' ', 'Space');
      await tab.key('ArrowRight');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      assert.equal((await snap()).blocks[0].grabbed, 'true');
      assert.equal((await snap()).events.filter((e) => e.name === 'ops').length, 0);

      await tab.key(' ', 'Space');
      const dropped = await snap();
      assert.equal(dropped.blocks[0].grabbed, null);
      assert.equal(dropped.blocks[0].area, '1,4,5,18');
      await tab.click('ui-button [data-slot="button"]');
      assert.deepEqual((await snap()).modelWide, [1, 2, 5, 16]);

      await tab.key(' ', 'Space');
      await tab.key('ArrowRight');
      const applied = await tab.evaluate(`(() => {
        const { el } = window.__agility;
        el.setAttribute('readonly', '');
        el.setAttribute('skin', 'ember');
        el.setAttribute('scheme', 'dark');
        return el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
      })()`);
      const aborted = await snap();
      assert.equal(applied, false);
      assert.equal(aborted.blocks[0].grabbed, null);
      assert.equal(aborted.dataReadonly, true);
      assert.equal(aborted.skin, 'ember');
      assert.equal(aborted.scheme, 'dark');
      assert.deepEqual(aborted.modelWide, [1, 2, 5, 16]);
      assert.equal(aborted.events.filter((e) => e.name === 'ops').length, 2);
      assert.equal(aborted.events.filter((e) => e.name === 'error')[0].detail.code, 'readonly');
      assert.equal(aborted.undoDisabled, true);
    });

    test('frame switch sets compact with data-checked; wide-only edits the compact frame wide implies', async () => {
      await mount();
      await tab.click('ui-segmented-control-item[value="compact"]');
      const c = await snap();
      assert.equal(c.frame, 'compact');
      assert.equal(c.cols, '8');
      assert.equal(c.wideChecked, false);
      assert.equal(c.compactChecked, true);
      assert.equal(c.blocks[0].area, '6,1,9,9');
      assert.equal(c.events.filter((e) => e.name === 'ops').length, 0);

      await mount({ frame: 'wide', skin: 'fjord', scheme: 'dark', contract: '0.1' }, WIDE_ONLY);
      assert.equal((await snap()).compactDisabled, false);
      await tab.click('ui-segmented-control-item[value="compact"]');
      await tab.chooseBlock('[data-block-id="h1"]');
      const d = await snap();
      assert.deepEqual([d.canvasFrame, d.cols, d.compactChecked, d.modelCompact], ['compact', '8', true, null]);
      await tab.key('ArrowDown', 'ArrowDown', ALT_BIT);
      const w = await snap();
      assert.deepEqual([d, w].map(({ blocks }) => blocks.map(({ area }) => area).join(' ')),
        ['1,1,5,9 5,1,16,9', '2,1,6,9 5,1,16,9']);
      assert.deepEqual([w.modelCompact, w.modelWide], [[2, 1, 6, 9], [1, 2, 5, 16]]);
    });
  });

  describe('pointer arrangement', () => {
    const HERO = '[data-block-id="hero"]';
    const FIGURE = '[data-block-id="figure"]';
    const WIDTH = `${FIGURE} [role=slider]`;
    const UNDO = 'ui-button [data-slot="button"]';
    const SECTION = {
      type: 'section', id: 's',
      blocks: [{ type: 'heading', id: 'hero', label: 'Hero' }, { type: 'figure', id: 'figure', label: 'Figure' }],
      layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
        wide: { cols: 12, ref: true, places: { hero: { area: [1, 2, 4, 6] }, figure: { area: [4, 4, 7, 8] } } },
        compact: { cols: 8, places: { hero: { area: [1, 1, 3, 7] }, figure: { area: [3, 1, 6, 8] } } },
      } },
    };
    const { places } = SECTION.layout.frames.wide;

    const mount = (readOnly = false, section = SECTION) => tab.evaluate(`(() => {
      const el = document.createElement('bp-agility'), events = [];
      el.readOnly = ${readOnly};
      el.addEventListener('bp-agility:ops', ({ detail }) => events.push(detail));
      document.getElementById('mount').replaceChildren(el);
      el.section = ${JSON.stringify(section)};
      scrollTo(0, 0);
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
      // Chromium uses the move's button field to decide when to release capture.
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

    test('J01 selects Hero, moves one track in one operation, and Undo restores its area', async () => {
      await mount();
      await tab.chooseBlock(HERO);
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
      assert.deepEqual(resized.frames.wide.places.figure.area, [4, 4, 7, 10]);
      assert.deepEqual(resized.events, [{ rev: '1', ops: [{ op: 'place', frame: 'wide', section: 's',
        id: 'figure', area: [4, 4, 7, 10], ifRev: '0' }] }]);
      await tab.click(UNDO);
      const undone = await snap();
      assert.deepEqual(undone.frames.wide.places.figure.area, places.figure.area);
      assert.equal(undone.undo, false);
      await tab.click(FIGURE);
      const key = { key: 'Z', code: 'KeyZ', modifiers: 10 }; // Ctrl+Shift
      await tab.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
      await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      const redone = await snap();
      assert.deepEqual(redone.frames.wide.places.figure.area, [4, 4, 7, 10]);
      assert.equal(redone.events.length, 3);
    });

    test('Shift+F2 opens the slider, Space keeps focus, arrows resize, Escape exits', async () => {
      await mount();
      await tab.click(FIGURE);
      const resize = { key: 'F2', code: 'F2', modifiers: 8 };
      await tab.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...resize });
      await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...resize });
      const focus = () => tab.evaluate(`document.activeElement.getAttribute('aria-label')`);
      assert.equal(await focus(), 'Figure width');
      await tab.key(' ', 'Space');
      // Let focus land after paint.
      await tab.evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      assert.equal(await focus(), 'Figure width');
      assert.equal((await snap()).sliderVisible, true);
      await tab.key('ArrowRight');
      assert.equal(await focus(), 'Figure width');
      assert.equal(await tab.evaluate(`document.querySelector('${UNDO}').title`), 'Undo: resize Image “Figure”');
      await tab.key('ArrowUp');
      assert.equal((await snap()).width, 6);
      await tab.key('Escape');
      assert.equal(await focus(), 'Image: Figure');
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

  describe('the M1 page and its proof', () => {
    const CANVAS = '[data-slot="agility-canvas"]';
    const ACTION = 'a[data-slot="agility-action"]';
    const HERO = '[data-block-id="h1"]';
    const button = (label) => `ui-button[aria-label="${label}"] [data-slot="button"]`;
    const undo = button('Undo'), redo = button('Redo'), publish = button('Publish request');

    const evaluate = (/** @type {string} */ js) => tab.evaluate(js);
    before(async () => {
      await evaluate(`(async () => {
        window.createM1Page = (await import('/src/model/m1-page.js')).createM1Page;
        window.q = (s) => document.querySelector(s);
        window.bundleFor = ({ docId, rev }) => ({ doc_id: docId, rev: Number(rev), status: 'pass',
          judge_version: 'test', judged_at: '2026-12-08T00:00:00Z', laws: [], boxes: {}, outline: [],
          reading_order: [], contrast: [], stress: [], diffs: [] });
        window.mount = () => {
          window.el = document.createElement('bp-agility');
          window.events = { proof: [], 'publish-request': [], ops: [] };
          for (const [name, list] of Object.entries(events)) {
            el.addEventListener('bp-agility:' + name, ({ detail }) => list.push(detail));
          }
          el.section = createM1Page();
          q('#mount').replaceChildren(el);
        };
      })()`);
    });
    const q = (selector) => `q(${JSON.stringify(selector)})`;
    const disabled = (selector) => evaluate(`${q(selector)}.hasAttribute('data-disabled')`);

    test('renders M1 in reading order, suppresses action navigation, and marks the active section', async () => {
      await evaluate('mount()');
      const blocks = await evaluate(`[...q('${CANVAS}[data-section="s1"]').children].map(block => {
        const content = block.firstElementChild;
        return [block.dataset.blockId, block.getAttribute('aria-label'), block.getAttribute('role'), content.tagName];
      })`);
      assert.deepEqual(blocks, [
        ['h1', 'Heading: Hero', 'group', 'H1'],
        ['p1', 'Paragraph: Start with a shape. See how it fits on a wide…', 'group', 'P'],
        ['img', 'Image: Figure', 'group', 'FIGURE'],
        ['a1', 'Action: Return to the top', 'group', 'A'],
      ]);
      assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Welcome');
      assert.deepEqual(await evaluate(`[${q(ACTION)}.textContent, ${q(ACTION)}.getAttribute('href')]`),
        ['Return to the top', '#s1']);
      await evaluate('el.readOnly = true');
      await tab.click(ACTION);
      assert.deepEqual(await evaluate('[location.hash, el.selected]'), ['', ['a1']]);
      assert.deepEqual(await evaluate(`['/page', 'https://example.test/', '//example.test', 'javascript:void(0)']
        .map(href => {
          const section = createM1Page();
          section.blocks.find(block => block.type === 'action').href = href;
          el.section = section;
          return ${q(ACTION)}.getAttribute('href');
        })`), ['/page', 'https://example.test/', null, null]);
      await evaluate('el.section = null');
      assert.equal(await evaluate(`${q(CANVAS)}.hasAttribute('data-section')`), false);
    });

    test('checks proof before requesting publish and invalidates it on content edits and history', async () => {
      await evaluate(`mount();
        el.docId = 'page';
        el.setAttribute('dataset', 'draft');
        el.accept = (ops, rev) => ({ rev: String(Number(rev) + 1) });
        el.proofProvider = async (scope) => bundleFor(scope);
      `);
      assert.equal(await disabled(publish), true);
      const bundle = await evaluate('el.proof()');
      assert.deepEqual(await evaluate('events.proof'), [{ bundle }]);
      assert.deepEqual(await evaluate('el.proofBundle'), bundle);
      assert.equal(await evaluate('el.isProofClean()'), true);
      assert.equal(await disabled(publish), false);
      await tab.click(publish);
      assert.deepEqual(await evaluate('events["publish-request"]'),
        [{ docId: 'page', dataset: 'draft', rev: '0', bundle }]);

      await evaluate('el.readOnly = true');
      assert.equal(await disabled(publish), true);
      await tab.click(publish);
      assert.equal(await evaluate('events["publish-request"].length'), 1);
      await evaluate('el.readOnly = false');
      const patch = { op: 'patch-block', id: 'h1', patch: { heading: 'Hello' } };
      assert.equal(await evaluate(`el.apply(${JSON.stringify(patch)})`), true);
      assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Hello');
      assert.deepEqual(await evaluate('events.ops'), [{ ops: [{ ...patch, section: 's1', ifRev: '0' }], rev: '1' }]);
      assert.equal(await evaluate('el.proofBundle'), null);
      assert.equal(await disabled(publish), true);
      await evaluate(`el.proofProvider = (scope) => ({ ...bundleFor(scope), rev: 0 });
        el.proof()`);
      assert.equal(await disabled(publish), true);
      await evaluate(`el.proofProvider = (scope) => ({ ...bundleFor(scope), status: 'fail' });
        el.proof()`);
      assert.equal(await disabled(publish), true);
      await evaluate("el.setProof(bundleFor({ docId: el.docId, rev: el.rev }))");
      assert.equal(await disabled(publish), false);
      await tab.click(undo);
      assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Welcome');
      assert.equal(await disabled(publish), true);
      await evaluate("el.setProof(bundleFor({ docId: el.docId, rev: el.rev }))");
      await tab.click(redo);
      assert.equal(await evaluate(`q('${HERO} h1').textContent`), 'Hello');
      assert.equal(await disabled(publish), true);
    });

    test('discards a proof that resolves after rebinding at the same revision', async () => {
      await evaluate(`mount();
        el.proofProvider = (scope) => new Promise(resolve => {
          window.finishProof = () => resolve(bundleFor(scope));
        });
        window.pendingProof = el.proof();
        el.docId = 'other-page';
        finishProof();
        pendingProof;
      `);
      assert.equal(await evaluate('el.proofBundle'), null);
      assert.deepEqual(await evaluate('events.proof'), []);
      assert.equal(await disabled(publish), true);
      await evaluate("el.setProof(bundleFor({ docId: el.docId, rev: el.rev }))");
      assert.equal(await disabled(publish), false);
      await evaluate('el.section = createM1Page()');
      assert.equal(await evaluate('el.proofBundle'), null);
      assert.equal(await disabled(publish), true);
    });
  });

  describe('several blocks', () => {
    const CANVAS = '[data-slot="agility-canvas"]';
    const BLOCK = '[data-slot="agility-block"]';
    const GROUP = ['hero', 'figure'];
    const CTRL = 2, META = 4, SHIFT = 8;
    const SECTION = {
      type: 'section', id: 's',
      blocks: [{ type: 'heading', id: 'hero', label: 'Hero' }, { type: 'figure', id: 'figure', label: 'Figure' },
        { type: 'paragraph', id: 'note', label: 'Note' }],
      layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
        wide: { cols: 12, ref: true, places: {
          hero: { area: [1, 2, 4, 5] }, figure: { area: [5, 5, 7, 9] }, note: { area: [9, 2, 11, 5] },
        } },
        compact: { cols: 8, places: {
          hero: { area: [1, 1, 4, 5] }, figure: { area: [4, 2, 6, 6] }, note: { area: [6, 3, 8, 7] },
        } },
      } },
    };

    test('M2 multi-select, pointer drag and Arrow nudge each move the group with atomic Undo and Redo', async () => {
      await tab.evaluate(`(() => {
        const el = document.createElement('bp-agility'), commits = [];
        el.section = ${JSON.stringify(SECTION)};
        el.addEventListener('bp-agility:ops', ({ detail }) => commits.push(detail));
        document.querySelector('#mount').replaceChildren(el);
        scrollTo(0, 0);
        window.editor = { el, commits };
      })()`);
      const snap = () => tab.evaluate(`(() => {
        const { el, commits } = window.editor;
        // The author's canvas. While a drag lasts, the page after the drop stands out of sight beside it.
        const blocks = [...el.querySelector('${CANVAS}').querySelectorAll('${BLOCK}')];
        const boxes = Object.fromEntries(blocks.map((block) => {
          const { x, y, width, height } = block.getBoundingClientRect();
          return [block.dataset.blockId, { x, y, width, height }];
        }));
        const painted = blocks.filter(block => block.getAttribute('aria-selected') === 'true');
        return { frames: el.section.layout.frames, selection: el.selected, painted: painted.map(b => b.dataset.blockId),
          boxes, commits, rev: el.rev, ghosts: el.querySelectorAll('[data-slot="agility-ghost"]').length };
      })()`);
      const mouse = (type, x, y, modifiers = 0, buttons = 0) => tab.send('Input.dispatchMouseEvent', {
        type, x, y, modifiers, buttons,
        button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
        ...(type === 'mouseMoved' ? {} : { clickCount: 1 }),
      });
      const point = async (id) => {
        const { x, y, width, height } = (await snap()).boxes[id];
        return { x: x + width / 2, y: y + height / 2 };
      };
      const click = async (id, modifiers = 0) => {
        const { x, y } = await point(id);
        await mouse('mouseMoved', x, y, modifiers);
        await mouse('mousePressed', x, y, modifiers, 1);
        await mouse('mouseReleased', x, y, modifiers);
      };
      const assertSelection = async (ids) => {
        const { selection, painted } = await snap();
        assert.deepEqual(selection, ids);
        assert.deepEqual(painted, ids);
      };
      await tab.click('[data-block-id="figure"]');
      await assertSelection(['figure']);
      await click('hero', SHIFT);
      await assertSelection(GROUP);
      await click('note', SHIFT);
      await assertSelection([...GROUP, 'note']);
      await click('note', SHIFT);
      await assertSelection(GROUP);
      await tab.click('[data-block-id="figure"]');
      await assertSelection(['figure']);
      await click('hero', SHIFT);
      await assertSelection(GROUP);

      const before = await snap();
      assert.deepEqual(before.frames, SECTION.layout.frames);
      assert.deepEqual(before.commits, []);
      assert.equal(before.rev, '0');
      const { dx, dy } = await tab.evaluate(`(() => {
        const css = getComputedStyle(document.querySelector('${CANVAS}'));
        return { dx: parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap),
          dy: parseFloat(css.gridTemplateRows) + parseFloat(css.rowGap) };
      })()`);
      const { x, y } = await point('figure');
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y, 0, 1);
      await mouse('mouseMoved', x + dx, y + dy, 0, 1);
      const preview = await snap();
      assert.deepEqual(preview, { ...before, ghosts: GROUP.length }, 'both blocks preview before any write');
      await mouse('mouseReleased', x + dx, y + dy);

      const assertCommit = (state, rev, cols) => {
        const expected = structuredClone(SECTION.layout.frames);
        const { places } = expected.wide;
        if (cols) {
          // The drag moves the pair a row down too. No row closes: that would carry the pair back up and the note, a
          // block not chosen, with it.
          places.hero.area = [2, 2 + cols, 5, 5 + cols];
          places.figure.area = [6, 5 + cols, 8, 9 + cols];
        }
        assert.deepEqual(state.frames, expected);
        assert.deepEqual(state.selection, GROUP);
        assert.deepEqual(state.painted, GROUP);
        assert.equal(state.ghosts, 0);
        assert.equal(state.rev, String(rev));
        assert.equal(state.commits.length, rev);
        const last = state.commits.at(-1);
        assert.equal(last.rev, String(rev));
        assert.deepEqual(last.ops.map(({ id }) => id).sort(), [...GROUP].sort());
        for (const { op, section, frame, area, id, ifRev } of last.ops) {
          assert.deepEqual({ op, section, frame, area, ifRev }, {
            op: 'place', section: 's', frame: 'wide', area: expected.wide.places[id].area, ifRev: String(rev - 1),
          });
        }
        const near = (actual, target, label) => assert.ok(Math.abs(actual - target) <= 1 / 32, `${label}: ${actual}`);
        for (const [id, { area }] of Object.entries(places)) {
          const home = before.boxes[id], moved = state.boxes[id];
          const [row, col] = SECTION.layout.frames.wide.places[id].area;
          near(moved.x - home.x, (area[1] - col) * dx, `${id} horizontal translation`);
          near(moved.y - home.y, (area[0] - row) * dy, `${id} vertical translation`);
          near(moved.width, home.width, `${id} width`);
          near(moved.height, home.height, `${id} height`);
        }
      };
      assertCommit(await snap(), 1, 1);
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      assertCommit(await snap(), 2, 2);

      for (const [modifier, rev, cols] of [[META, 3, 1], [CTRL | SHIFT, 4, 2]]) {
        const key = { key: modifier & SHIFT ? 'Z' : 'z', code: 'KeyZ', modifiers: modifier };
        await tab.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
        await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
        assertCommit(await snap(), rev, cols);
      }
    });
  });
});
