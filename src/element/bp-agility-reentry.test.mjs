// Headless Chrome re-entrancy regressions for <bp-agility>: a host that answers late, or a listener that swaps the
// page, moves the focus, undoes or locks the page while the editor is busy. The canvas, the selection, the focus
// and what the host is told stay in step.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

/** CDP's Alt bit: Alt+arrows move a block, plain arrows move focus between blocks. */
const ALT_BIT = 1;
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> re-entrancy in headless Chrome', { skip }, () => {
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

  describe('a late or changed answer', () => {
    const S1 = {
      type: 'section', id: 's1', _rev: 'server-original',
      blocks: [
        { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
        { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: {
          wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } },
          compact: { cols: 8, places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
        },
        relations: [],
      },
    };
    const S2 = { ...S1, id: 's2', _rev: 's2-rev' };

    const mount = (/** @type {Record<string, any>} */ attrs = { frame: 'wide' }, /** @type {any} */ sec = S1) =>
      tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const events = [], el = document.createElement('bp-agility');
        for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) el.setAttribute(k, String(v));
        for (const n of ['ready', 'select', 'ops', 'error']) {
          el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
        }
        window.__edge = { el, events };
        root.append(el);
        el.section = ${JSON.stringify(sec)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);

    test('Tab away while lifted drops through acceptance and leaves the canvas', async () => {
      await mount({ frame: 'wide' }, { ...S1, _rev: '0' });
      await tab.key('Tab');
      await tab.key('Tab');
      await tab.key(' ', 'Space');
      await tab.key('ArrowRight');
      await tab.key('Tab');

      const res = await tab.evaluate(`(() => {
        const { el, events } = window.__edge;
        const hero = el.querySelector('[data-block-id="h1"]');
        const fig = el.querySelector('[data-block-id="img"]');
        return {
          activeId: document.activeElement?.getAttribute('data-block-id') ?? null,
          inCanvas: el.querySelector('[data-slot="agility-canvas"]').contains(document.activeElement),
          heroGrabbed: hero.getAttribute('aria-grabbed'),
          heroSelected: hero.getAttribute('aria-selected'),
          figSelected: fig.getAttribute('aria-selected'),
          heroArea: el.section.layout.frames.wide.places.h1.area,
          rev: el.rev,
          ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
        };
      })()`);

      assert.equal(res.activeId, null);
      assert.equal(res.inCanvas, false);
      assert.equal(res.heroGrabbed, null);
      assert.equal(res.heroSelected, 'true');
      assert.equal(res.figSelected, 'false');
      assert.deepEqual(res.heroArea, [1, 3, 5, 17]);
      assert.equal(res.rev, '1');
      assert.equal(res.ops.length, 1);
      assert.deepEqual(res.ops[0].ops[0].area, [1, 3, 5, 17]);
      assert.equal(res.ops[0].rev, '1');
    });

    test('stale async response after assigning el.section = s2 does not overwrite s2', async () => {
      await mount();
      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__edge;
        let finishAccept;
        el.accept = () => new Promise((r) => { finishAccept = r; });
        el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
        el.section = ${JSON.stringify(S2)};
        finishAccept({ rev: 'stale-s1-rev' });
        await new Promise((r) => setTimeout(r, 20));
        let failAccept;
        el.accept = () => new Promise((_, rej) => { failAccept = rej; });
        el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
        el.section = ${JSON.stringify(S1)};
        failAccept(new Error('late reject'));
        await new Promise((r) => setTimeout(r, 20));
        return {
          sectionId: el.section.id,
          rev: el.rev,
          heroArea: el.section.layout.frames.wide.places.h1.area,
          ops: events.filter((e) => e.name === 'ops'),
          errors: events.filter((e) => e.name === 'error'),
        };
      })()`);

      assert.equal(res.sectionId, 's1');
      assert.equal(res.rev, 'server-original');
      assert.deepEqual(res.heroArea, [1, 2, 5, 16]);
      assert.equal(res.ops.length, 0);
      assert.equal(res.errors.length, 0);
    });

    test('mutating an apply() op while acceptance is pending cannot alter rendered or emitted area', async () => {
      await mount();
      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__edge;
        let finish;
        el.accept = () => new Promise((r) => { finish = r; });
        const op = { op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] };
        el.apply(op);
        op.area[1] = 4;
        op.area[3] = 18;
        finish({ rev: 'srv-accepted' });
        await new Promise((r) => setTimeout(r, 20));
        return {
          domArea: el.querySelector('[data-block-id="h1"]').getAttribute('data-area'),
          modelArea: el.section.layout.frames.wide.places.h1.area,
          emitted: events.filter((e) => e.name === 'ops')[0]?.detail,
        };
      })()`);

      assert.equal(res.domArea, '1,3,5,17');
      assert.deepEqual(res.modelArea, [1, 3, 5, 17]);
      assert.deepEqual(res.emitted.ops[0].area, [1, 3, 5, 17]);
      assert.equal(res.emitted.rev, 'srv-accepted');
    });

    test('re-entrant section swap in bp-agility:select during async undo emits no stale ops', async () => {
      await mount({ frame: 'wide' }, { ...S1, _rev: '0' });
      await tab.chooseBlock('[data-block-id="h1"]');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      await tab.click('[data-block-id="img"]');

      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__edge;
        events.length = 0;
        let finish;
        el.accept = () => new Promise((r) => { finish = r; });
        el.addEventListener('bp-agility:select', () => { el.section = ${JSON.stringify(S2)}; }, { once: true });
        el.undo();
        finish({ rev: 's1-undo-rev' });
        await new Promise((r) => setTimeout(r, 20));
        return {
          sectionId: el.section.id, rev: el.rev,
          ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
        };
      })()`);

      assert.equal(res.sectionId, 's2');
      assert.equal(res.rev, 's2-rev');
      assert.equal(res.ops.length, 0, 'must not emit stale s1/s2-rev ops');
    });
  });

  describe('a listener that swaps, applies or locks', () => {
    const S1 = {
      type: 'section', id: 's1', _rev: '0',
      blocks: [
        { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
        { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: {
          wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } },
        },
        relations: [],
      },
    };
    const ALT = {
      type: 'section', id: 's-alt', _rev: 'alt-rev',
      blocks: [
        { type: 'heading', id: 'alt-a', level: 2, label: 'Alt A', heading: 'Alt A' },
        { type: 'figure', id: 'alt-b', label: 'Alt B', caption: 'Alt B' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: {
          wide: { cols: 24, ref: true, places: { 'alt-a': { area: [1, 1, 4, 13] }, 'alt-b': { area: [4, 1, 8, 25] } } },
        },
        relations: [],
      },
    };

    // Snapshot of the element as seen by a host: section, rev, painted block ids, focus, selections and ops.
    const STATE = `(() => {
      const { el, events } = window.__re;
      const canvas = el.querySelector('[data-slot="agility-canvas"]');
      return {
        sectionId: el.section?.id ?? null, rev: el.rev, selected: el.selected, readOnly: el.readOnly,
        blockIds: [...canvas.querySelectorAll('[data-slot="agility-block"]')]
          .map((n) => n.getAttribute('data-block-id')),
        places: el.section?.layout.frames.wide.places ?? null,
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
        errors: events.filter((e) => e.name === 'error').map((e) => e.detail.code),
      };
    })()`;
    const wait = 'await new Promise((r) => setTimeout(r, 20));';

    /** Mounts a fresh element on S1 and focuses Hero with a real click. */
    const mount = async () => {
      await tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const events = [], el = document.createElement('bp-agility');
        el.setAttribute('frame', 'wide');
        for (const n of ['select', 'ops', 'error']) {
          el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
        }
        window.__re = { el, events };
        root.append(el);
        el.section = ${JSON.stringify(S1)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      await tab.chooseBlock('[data-block-id="h1"]');
    };

    /** Starts a deferred apply, installs `listener` on the element, settles it and returns the host-visible state. */
    const swapDuringSettle = (/** @type {string} */ type, /** @type {string} */ opts) => tab.evaluate(`(async () => {
      const { el, events } = window.__re;
      let finish, fired = 0;
      el.accept = () => new Promise((r) => { finish = r; });
      el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
      events.length = 0;
      el.addEventListener(${JSON.stringify(type)}, () => { fired += 1; el.section = ${JSON.stringify(ALT)}; }, ${opts});
      finish({ rev: 's1-accepted' });
      ${wait}
      return { fired, ...${STATE} };
    })()`);

    test('focusout listener swapping el.section during deferred settlement leaves the canvas on it', async () => {
      await mount();
      const res = await swapDuringSettle('focusout', '{ once: true }');
      assert.equal(res.fired, 1, 'the focusout listener must run during settlement');
      assert.equal(res.sectionId, 's-alt');
      assert.equal(res.rev, 'alt-rev');
      assert.deepEqual(res.blockIds, ['alt-a', 'alt-b'], 'canvas must paint the current el.section, not stale s1');
      assert.equal(res.ops.length, 0);
    });

    test('capturing focusin swap during render focus restoration never selects a detached s1 block', async () => {
      await mount();
      const res = await swapDuringSettle('focusin', '{ capture: true, once: true }');
      assert.equal(res.fired, 1, 'the capturing focusin listener must run during settlement');
      assert.equal(res.sectionId, 's-alt');
      assert.deepEqual(res.blockIds, ['alt-a', 'alt-b']);
      assert.deepEqual(res.selected, []);
      const altIds = new Set(ALT.blocks.map((b) => b.id));
      for (const id of res.selects.flat()) {
        assert.ok(altIds.has(id), `bp-agility:select emitted ${id}, absent from s-alt`);
      }
      assert.equal(res.ops.length, 0);
    });

    test('nested deferred apply started in focus restoration keeps pending across apply/undo', async () => {
      for (const mode of ['apply', 'undo']) {
        await mount();
        if (mode !== 'apply') await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        const outer = mode === 'apply' ? `el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 4, 5, 18] })`
          : 'el.undo()';
        const res = await tab.evaluate(`(async () => {
          const { el, events } = window.__re;
          events.length = 0;
          el.accept = null;
          let finish, nested = null;
          el.addEventListener('focusin', () => {
            el.accept = () => new Promise((r) => { finish = r; });
            nested = el.apply({ op: 'place', frame: 'wide', id: 'img', area: [1, 13, 12, 24] });
          }, { once: true });
          const outer = ${outer};
          const third = el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 5, 5, 19] });
          const revBefore = el.rev;
          finish({ rev: 'nested-accepted' });
          ${wait}
          return { outer, nested, third, revBefore, ...${STATE} };
        })()`);

        assert.equal(res.outer, true, mode);
        assert.equal(res.nested, true, `${mode}: nested apply starts after the outer settled`);
        assert.equal(res.third, false, `${mode}: a third apply must not run while the nested one is pending`);
        assert.equal(res.rev, 'nested-accepted', mode);
        assert.equal(res.ops.length, 2, mode);
        assert.equal(res.ops[1].ops[0].ifRev, res.revBefore, `${mode}: nested request is fenced on the outer rev`);
        assert.deepEqual(res.places.img.area, [1, 13, 12, 24], mode);
      }
    });

    test('readonly set by a bp-agility:ops listener during dropLift stops the outer apply/undo', async () => {
      for (const mode of ['apply', 'undo']) {
        await mount();
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        await tab.key(' ', 'Space');
        await tab.key('ArrowRight');
        const call = mode === 'apply' ? `el.apply({ op: 'place', frame: 'wide', id: 'img', area: [1, 13, 12, 24] })`
          : 'el.undo()';
        const res = await tab.evaluate(`(async () => {
          const { el, events } = window.__re;
          events.length = 0;
          el.addEventListener('bp-agility:ops', () => { el.readOnly = true; }, { once: true });
          const result = ${call};
          ${wait}
          return { result, ...${STATE} };
        })()`);

        assert.equal(res.result, false, `${mode} must refuse once readonly`);
        assert.equal(res.readOnly, true, mode);
        assert.equal(res.ops.length, 1, `${mode}: only the lift drop commits`);
        assert.equal(res.rev, '2', mode);
        assert.deepEqual(res.places.h1.area, [1, 4, 5, 18], mode);
        assert.deepEqual(res.places.img.area, [1, 14, 12, 25], mode);
        assert.deepEqual(res.errors, mode === 'apply' ? ['readonly'] : [], mode);
      }
    });
  });

  describe('focus moved while the canvas is drawn', () => {
    const S1 = {
      type: 'section', id: 's1', _rev: '0',
      blocks: [
        { type: 'heading', id: 'a', level: 1, label: 'Block A', heading: 'Alpha' },
        { type: 'figure', id: 'b', label: 'Block B', caption: 'Beta' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: { wide: { cols: 24, ref: true, places: { a: { area: [1, 2, 5, 10] }, b: { area: [1, 12, 5, 20] } } } },
        relations: [],
      },
    };
    const S2 = {
      type: 'section', id: 's2', _rev: 's2-rev',
      blocks: [
        { type: 'heading', id: 'x', level: 1, label: 'Block X', heading: 'Xray' },
        { type: 'figure', id: 'b', label: 'Block B2', caption: 'Beta 2' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: { wide: { cols: 24, ref: true, places: { x: { area: [1, 1, 4, 12] }, b: { area: [4, 1, 8, 20] } } } },
        relations: [],
      },
    };

    const STATE = `(() => {
      const { el, events } = window.__r2;
      const canvas = el.querySelector('[data-slot="agility-canvas"]');
      const blocks = [...canvas.querySelectorAll('[data-slot="agility-block"]')].map((n) => ({
        id: n.getAttribute('data-block-id'),
        selected: n.getAttribute('aria-selected'),
        dataSelected: n.hasAttribute('data-selected'),
      }));
      return {
        sectionId: el.section?.id ?? null, rev: el.rev, selected: el.selected,
        activeTag: document.activeElement?.tagName ?? null,
        activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        blockIds: blocks.map((b) => b.id), blocks,
        places: el.section?.layout.frames.wide.places ?? null,
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
      };
    })()`;

    const mount = async (/** @type {Record<string, string>} */ attrs = { frame: 'wide' }) => {
      await tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const events = [], el = document.createElement('bp-agility');
        for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) el.setAttribute(k, v);
        for (const n of ['select', 'ops', 'error']) {
          el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
        }
        window.__r2 = { el, events };
        root.append(el);
        el.section = ${JSON.stringify(S1)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);
      await tab.chooseBlock('[data-block-id="a"]');
    };

    test('Blur focusBlock(B) and capturing focus redirect to B keep outline, selection and focus synced', async () => {
      await mount();
      const resA = await tab.evaluate(`(() => {
        const { el } = window.__r2;
        const a = el.querySelector('[data-block-id="a"]');
        a.addEventListener('blur', () => { el.focusBlock('b'); }, { once: true });
        el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
        return ${STATE};
      })()`);
      assert.deepEqual(resA.selected, ['b']);
      assert.equal(resA.activeId, 'b');
      assert.deepEqual(resA.blocks.map((x) => [x.id, x.selected, x.dataSelected]),
        [['a', 'false', false], ['b', 'true', true]]);

      await mount();
      await tab.evaluate(`(() => {
        const { el } = window.__r2;
        el.addEventListener('focus', (ev) => {
          if (ev.target?.getAttribute?.('data-block-id') === 'a') {
            el.querySelector('[data-block-id="b"]')?.focus();
          }
        }, { capture: true, once: true });
        el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
      })()`);
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      const resB = await tab.evaluate(STATE);
      assert.equal(resB.activeId, 'b');
      assert.deepEqual(resB.selected, ['b']);
      assert.deepEqual(resB.blocks.map((x) => [x.id, x.selected, x.dataSelected]),
        [['a', 'false', false], ['b', 'true', true]]);
      assert.deepEqual(resB.places.a.area, [1, 3, 5, 11]);
      assert.deepEqual(resB.places.b.area, [1, 13, 5, 21]);
    });

    test('Nested synchronous apply() started from A blur preserves keyboard focus on A', async () => {
      await mount();
      const res = await tab.evaluate(`(() => {
        const { el, events } = window.__r2;
        events.length = 0;
        const a = el.querySelector('[data-block-id="a"]');
        a.addEventListener('blur', () => {
          el.apply({ op: 'place', frame: 'wide', id: 'b', area: [1, 13, 5, 21] });
        }, { once: true });
        el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
        return ${STATE};
      })()`);

      assert.equal(res.activeId, 'a');
      assert.deepEqual(res.ops.map((o) => [o.ops[0].id, o.rev]), [['a', '1'], ['b', '2']]);
    });

    test('Undo focusin redirect emits no stale select, and rejected deferred Undo keeps new selection', async () => {
      await mount();
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      await tab.click('[data-block-id="b"]');
      const resA = await tab.evaluate(`(() => {
        const { el, events } = window.__r2;
        events.length = 0;
        el.addEventListener('focusin', () => { el.focusBlock('b'); }, { once: true });
        el.undo();
        return ${STATE};
      })()`);
      assert.deepEqual(resA.selected, ['b']);
      assert.deepEqual(resA.selects.at(-1), ['b']);
      assert.equal(resA.selects.some((ids) => ids[0] === 'a'), false, 'must not emit stale select([a])');

      await mount();
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      const resB = await tab.evaluate(`(async () => {
        const { el, events } = window.__r2;
        events.length = 0;
        let fail;
        el.accept = () => new Promise((_, rej) => { fail = rej; });
        el.undo();
        el.focusBlock('b');
        fail(new Error('conflict'));
        await new Promise((r) => setTimeout(r, 20));
        return ${STATE};
      })()`);
      assert.deepEqual(resB.selected, ['b']);
      assert.equal(resB.activeId, 'b');
      assert.deepEqual(resB.blocks.map((x) => [x.id, x.selected]), [['a', 'false'], ['b', 'true']]);
    });

    test('Capturing pointerdown swapping section + focusing B never lets bubbling clear selection', async () => {
      await mount();
      await tab.evaluate(`(() => {
        const { el, events } = window.__r2;
        events.length = 0;
        el.addEventListener('pointerdown', () => {
          el.section = ${JSON.stringify(S2)};
          el.focusBlock('b');
        }, { capture: true, once: true });
      })()`);
      await tab.chooseBlock('[data-block-id="a"]');
      const res = await tab.evaluate(STATE);
      assert.equal(res.sectionId, 's2');
      assert.deepEqual(res.selected, ['b']);
      assert.equal(res.activeId, 'b');
      assert.equal(res.selects.some((ids) => ids.length === 0), false, 'detached pointerdown must not clear selection');
    });

    test('Changing doc-id while deferred apply() is pending invalidates the old doc settlement', async () => {
      await mount({ frame: 'wide', 'doc-id': 'old-doc', dataset: 'production' });
      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__r2;
        events.length = 0;
        let finish;
        el.accept = () => new Promise((r) => { finish = r; });
        el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
        el.setAttribute('doc-id', 'new-doc');
        finish({ rev: 'old-doc-rev-1' });
        await new Promise((r) => setTimeout(r, 20));
        return { docId: el.docId, ...${STATE} };
      })()`);

      assert.equal(res.docId, 'new-doc');
      assert.equal(res.rev, '0');
      assert.deepEqual(res.places.a.area, [1, 2, 5, 10]);
      assert.equal(res.ops.length, 0);
    });
  });

  describe('deep chains, a ShadowRoot and nested Undo', () => {
    function makeMany(/** @type {number} */ n) {
      const blocks = [], places = {};
      for (let i = 1; i <= n; i++) {
        const id = `b${i}`;
        blocks.push({ type: 'heading', id, level: 2, label: `Block ${i}`, heading: `B${i}` });
        places[id] = { area: [i, 1, i + 1, 10] };
      }
      return {
        type: 'section', id: 's-many', _rev: '0', blocks,
        layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
          frames: { wide: { cols: 24, ref: true, places } }, relations: [] },
      };
    }

    const S1 = {
      type: 'section', id: 's1', _rev: '0',
      blocks: [
        { type: 'heading', id: 'a', level: 1, label: 'Block A', heading: 'Alpha' },
        { type: 'figure', id: 'b', label: 'Block B', caption: 'Beta' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: { wide: { cols: 24, ref: true, places: { a: { area: [1, 2, 5, 10] }, b: { area: [1, 12, 5, 20] } } } },
        relations: [],
      },
    };
    const S2 = {
      type: 'section', id: 's2', _rev: 's2-rev',
      blocks: [
        { type: 'heading', id: 'x', level: 1, label: 'Block X', heading: 'Xray' },
        { type: 'figure', id: 'b', label: 'Block B2', caption: 'Beta 2' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: { wide: { cols: 24, ref: true, places: { x: { area: [1, 1, 4, 12] }, b: { area: [4, 1, 8, 20] } } } },
        relations: [],
      },
    };
    const MANY_17 = makeMany(17);

    const mount = (/** @type {any} */ sec = S1, shadow = false) => tab.evaluate(`(async () => {
      const root = document.getElementById('mount');
      root.replaceChildren();
      let container = root;
      if (${JSON.stringify(shadow)}) {
        const host = document.createElement('div');
        root.append(host);
        container = host.attachShadow({ mode: 'open' });
      }
      const events = [], el = document.createElement('bp-agility');
      el.setAttribute('frame', 'wide');
      for (const n of ['select', 'ops', 'error']) {
        el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
      }
      window.__r3 = { el, events, container };
      container.append(el);
      el.section = ${JSON.stringify(sec)};
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);

    test('17-block blur chain replacing section on block 17 paints the new section', async () => {
      await mount(MANY_17, false);
      const res = await tab.evaluate(`(() => {
        const { el } = window.__r3;
        let blurs = 0;
        for (let i = 1; i <= 16; i++) {
          const cur = el.querySelector('[data-block-id="b' + i + '"]');
          const next = el.querySelector('[data-block-id="b' + (i + 1) + '"]');
          cur.addEventListener('blur', () => { blurs += 1; next.focus(); }, { once: true });
        }
        el.querySelector('[data-block-id="b17"]').addEventListener('blur', () => {
          blurs += 1;
          el.section = ${JSON.stringify(S2)};
        }, { once: true });
        el.focusBlock('b1');
        el.apply({ op: 'place', frame: 'wide', id: 'b1', area: [1, 2, 2, 11] });
        const ids = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => n.getAttribute('data-block-id'));
        return { blurs, sectionId: el.section.id, rev: el.rev, ids };
      })()`);

      assert.equal(res.blurs, 17);
      assert.equal(res.sectionId, 's2');
      assert.equal(res.rev, 's2-rev');
      assert.deepEqual(res.ids, ['x', 'b']);
    });

    test('Blur-triggered section swap inside a ShadowRoot paints the new section', async () => {
      await mount(S1, true);
      const res = await tab.evaluate(`(() => {
        const { el } = window.__r3;
        let blurs = 0;
        el.focusBlock('a');
        el.querySelector('[data-block-id="a"]').addEventListener('blur', () => {
          blurs += 1;
          el.section = ${JSON.stringify(S2)};
        }, { once: true });
        el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
        const ids = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => n.getAttribute('data-block-id'));
        return { blurs, sectionId: el.section.id, rev: el.rev, ids };
      })()`);

      assert.equal(res.blurs, 1);
      assert.equal(res.sectionId, 's2');
      assert.equal(res.rev, 's2-rev');
      assert.deepEqual(res.ids, ['x', 'b']);
    });

    test('Capturing focusin redirecting a.focus() to b.focus() keeps B selected for ArrowRight', async () => {
      await mount(S1, false);
      await tab.click('[data-block-id="b"]');
      await tab.evaluate(`(() => {
        const { el } = window.__r3;
        const a = el.querySelector('[data-block-id="a"]');
        const b = el.querySelector('[data-block-id="b"]');
        el.addEventListener('focusin', (ev) => {
          if (ev.target === a) b.focus();
        }, { capture: true, once: true });
        a.focus();
      })()`);
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

      const res = await tab.evaluate(`(() => {
        const { el } = window.__r3;
        return {
          activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
          selected: el.selected,
          aSel: el.querySelector('[data-block-id="a"]').getAttribute('aria-selected'),
          bSel: el.querySelector('[data-block-id="b"]').getAttribute('aria-selected'),
          aArea: el.section.layout.frames.wide.places.a.area,
          bArea: el.section.layout.frames.wide.places.b.area,
        };
      })()`);

      assert.equal(res.activeId, 'b');
      assert.deepEqual(res.selected, ['b']);
      assert.equal(res.aSel, 'false');
      assert.equal(res.bSel, 'true');
      assert.deepEqual(res.aArea, [1, 2, 5, 10]);
      assert.deepEqual(res.bArea, [1, 13, 5, 21]);
    });

    test('Capturing keydown replacing section + focusing B ignores detached keydown', async () => {
      await mount(S1, false);
      await tab.chooseBlock('[data-block-id="a"]');
      await tab.evaluate(`(() => {
        const { el } = window.__r3;
        el.addEventListener('keydown', () => {
          el.section = ${JSON.stringify(S2)};
          el.focusBlock('b');
        }, { capture: true, once: true });
      })()`);
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

      const res = await tab.evaluate(`(() => {
        const { el, events } = window.__r3;
        return {
          sectionId: el.section.id,
          selected: el.selected,
          bArea: el.section.layout.frames.wide.places.b.area,
          ops: events.filter((e) => e.name === 'ops'),
        };
      })()`);

      assert.equal(res.sectionId, 's2');
      assert.deepEqual(res.selected, ['b']);
      assert.deepEqual(res.bArea, [4, 1, 8, 20]);
      assert.equal(res.ops.length, 0);
    });

    test('Nested blur-Undo emits no stale select([b]); deferred Undo after B emits select([a])', async () => {
      // 4a: Move A, Move B, focus A, call Undo with blur calling Undo again -> no stale select([b]).
      await mount(S1, false);
      await tab.chooseBlock('[data-block-id="a"]');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      await tab.click('[data-block-id="b"]');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      await tab.chooseBlock('[data-block-id="a"]');
      const resA = await tab.evaluate(`(() => {
        const { el, events } = window.__r3;
        events.length = 0;
        el.querySelector('[data-block-id="a"]').addEventListener('blur', () => { el.undo(); }, { once: true });
        el.undo();
        return {
          selected: el.selected,
          selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
          aArea: el.section.layout.frames.wide.places.a.area,
          bArea: el.section.layout.frames.wide.places.b.area,
        };
      })()`);
      assert.deepEqual(resA.selected, ['a']);
      assert.deepEqual(resA.aArea, [1, 2, 5, 10]);
      assert.deepEqual(resA.bArea, [1, 12, 5, 20]);
      assert.equal(resA.selects.some((ids) => ids[0] === 'b'), false, 'must not emit stale select([b])');

      // 4b: Move A, start deferred Undo, focus B while pending, accept Undo -> must emit select([a]).
      await mount(S1, false);
      await tab.chooseBlock('[data-block-id="a"]');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      const resB = await tab.evaluate(`(async () => {
        const { el, events } = window.__r3;
        events.length = 0;
        let finish;
        el.accept = () => new Promise((r) => { finish = r; });
        el.undo();
        el.focusBlock('b');
        finish({ rev: '2' });
        await new Promise((r) => setTimeout(r, 20));
        return {
          selected: el.selected,
          selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        };
      })()`);
      assert.deepEqual(resB.selected, ['a']);
      assert.deepEqual(resB.selects, [['b'], ['a']]);
    });
  });

  describe('three blocks', () => {
    const S3 = {
      type: 'section', id: 's3', _rev: '0',
      blocks: [
        { type: 'heading', id: 'a', level: 1, label: 'Block A', heading: 'Alpha' },
        { type: 'figure', id: 'b', label: 'Block B', caption: 'Beta' },
        { type: 'figure', id: 'c', label: 'Block C', caption: 'Gamma' },
      ],
      layout: {
        mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
        frames: {
          wide: {
            cols: 24, ref: true,
            places: {
              a: { area: [1, 2, 4, 8] },
              b: { area: [1, 10, 4, 16] },
              c: { area: [5, 2, 8, 8] },
            },
          },
        },
        relations: [],
      },
    };

    describe('the host moves the focus from its ops listener', () => {
      const mount = () => tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const events = [], el = document.createElement('bp-agility');
        el.setAttribute('frame', 'wide');
        for (const n of ['select', 'ops', 'error']) {
          el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
        }
        window.__r4 = { el, events };
        root.append(el);
        el.section = ${JSON.stringify(S3)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);

      test('Nested blur-Undo drops stale queued select([a]) after outer ops focuses C', async () => {
        await mount();
        await tab.chooseBlock('[data-block-id="a"]');
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        await tab.click('[data-block-id="b"]');
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

        const res = await tab.evaluate(`(() => {
          const { el, events } = window.__r4;
          events.length = 0;
          el.querySelector('[data-block-id="b"]').addEventListener('blur', () => { el.undo(); }, { once: true });
          el.addEventListener('bp-agility:ops', () => { el.focusBlock('c'); }, { once: true });
          el.undo();
          return {
            activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
            selected: el.selected,
            selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
            opsCount: events.filter((e) => e.name === 'ops').length,
            aArea: el.section.layout.frames.wide.places.a.area,
            bArea: el.section.layout.frames.wide.places.b.area,
          };
        })()`);

        assert.equal(res.activeId, 'c');
        assert.deepEqual(res.selected, ['c']);
        assert.deepEqual(res.selects, [['c']], 'stale queued select([a]) must not fire after select([c])');
        assert.equal(res.opsCount, 2, 'both accepted Undo op batches must still be emitted');
        assert.deepEqual(res.aArea, [1, 2, 4, 8]);
        assert.deepEqual(res.bArea, [1, 10, 4, 16]);
      });

      test('Tab after lift keeps C focused/selected when bp-agility:ops calls focusBlock(c)', async () => {
        await mount();
        await tab.chooseBlock('[data-block-id="a"]');
        await tab.key(' ');
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        await tab.evaluate(`(() => {
          const { el, events } = window.__r4;
          events.length = 0;
          el.addEventListener('bp-agility:ops', () => { el.focusBlock('c'); }, { once: true });
        })()`);
        await tab.key('Tab');

        const afterTab = await tab.evaluate(`(() => {
          const { el, events } = window.__r4;
          return {
            activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
            selected: el.selected,
            aSel: el.querySelector('[data-block-id="a"]').getAttribute('aria-selected'),
            bSel: el.querySelector('[data-block-id="b"]').getAttribute('aria-selected'),
            cSel: el.querySelector('[data-block-id="c"]').getAttribute('aria-selected'),
            selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
            aArea: el.section.layout.frames.wide.places.a.area,
          };
        })()`);

        assert.equal(afterTab.activeId, 'c');
        assert.deepEqual(afterTab.selected, ['c']);
        assert.equal(afterTab.aSel, 'false');
        assert.equal(afterTab.bSel, 'false');
        assert.equal(afterTab.cSel, 'true');
        assert.deepEqual(afterTab.selects, [['c']]);
        assert.deepEqual(afterTab.aArea, [1, 3, 4, 9]);

        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        const afterArrow = await tab.evaluate(`(() => {
          const { el } = window.__r4;
          return {
            bArea: el.section.layout.frames.wide.places.b.area,
            cArea: el.section.layout.frames.wide.places.c.area,
          };
        })()`);

        assert.deepEqual(afterArrow.bArea, [1, 10, 4, 16]);
        assert.deepEqual(afterArrow.cArea, [4, 3, 7, 9]);
      });

      test('Clicking B while lifted keeps C focused/selected when bp-agility:ops calls focusBlock(c)', async () => {
        await mount();
        await tab.chooseBlock('[data-block-id="a"]');
        await tab.key(' ');
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        await tab.evaluate(`(() => {
          const { el, events } = window.__r4;
          events.length = 0;
          el.addEventListener('bp-agility:ops', () => { el.focusBlock('c'); }, { once: true });
        })()`);
        await tab.click('[data-block-id="b"]');
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

        const res = await tab.evaluate(`(() => {
          const { el, events } = window.__r4;
          return {
            activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
            selected: el.selected,
            selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
            bArea: el.section.layout.frames.wide.places.b.area,
            cArea: el.section.layout.frames.wide.places.c.area,
          };
        })()`);

        assert.equal(res.activeId, 'c');
        assert.deepEqual(res.selected, ['c']);
        assert.deepEqual(res.selects, [['c']]);
        assert.deepEqual(res.bArea, [1, 10, 4, 16]);
        assert.deepEqual(res.cArea, [4, 3, 7, 9]);
      });
    });

    describe('the host moves the focus from its select listener', () => {
      const mount = () => tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const wrap = document.createElement('div');
        const el = document.createElement('bp-agility');
        el.setAttribute('frame', 'wide');
        const parentSelects = [];
        wrap.addEventListener('bp-agility:select', (e) => parentSelects.push(e.detail.ids));
        wrap.append(el);
        root.append(wrap);
        window.__r5 = { el, parentSelects };
        el.section = ${JSON.stringify(S3)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);

      test('Lift A + ArrowRight + focus to B: select listener focusing C keeps parent order [b] then [c]', async () => {
        await mount();
        await tab.chooseBlock('[data-block-id="a"]');
        await tab.key(' ');
        await tab.key('ArrowRight');
        await tab.evaluate(`(() => {
          const { el, parentSelects } = window.__r5;
          parentSelects.length = 0;
          el.addEventListener('bp-agility:select', (e) => {
            if (e.detail.ids[0] === 'b') el.focusBlock('c');
          });
          // Tab leaves the canvas now, so focus moves to B the way a host or a click would.
          el.querySelector('[data-block-id="b"]').focus();
        })()`);
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

        const res = await tab.evaluate(`(() => {
          const { el, parentSelects } = window.__r5;
          return {
            parentSelects,
            activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
            selected: el.selected,
            aArea: el.section.layout.frames.wide.places.a.area,
            bArea: el.section.layout.frames.wide.places.b.area,
            cArea: el.section.layout.frames.wide.places.c.area,
          };
        })()`);

        assert.deepEqual(res.parentSelects, [['b'], ['c']], 'parent must see [b] before [c]');
        assert.equal(res.activeId, 'c');
        assert.deepEqual(res.selected, ['c']);
        assert.deepEqual(res.aArea, [1, 3, 4, 9]);
        assert.deepEqual(res.bArea, [1, 10, 4, 16]);
        assert.deepEqual(res.cArea, [4, 3, 7, 9]);
      });
    });

    describe('focus in the toolbar, and in an iframe', () => {
      const shiftTab = async () => {
        await tab.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', modifiers: 8 });
        await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', modifiers: 8 });
      };

      const mount = () => tab.evaluate(`(async () => {
        const root = document.getElementById('mount');
        root.replaceChildren();
        const el = document.createElement('bp-agility');
        el.setAttribute('frame', 'wide');
        const ops = [];
        el.addEventListener('bp-agility:ops', (e) => ops.push(e.detail));
        root.append(el);
        window.__r6 = { el, ops };
        el.section = ${JSON.stringify(S3)};
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()`);

      test('Deferred Alt+ArrowRight on C + one Shift+Tab to Wide keeps focus on Wide after resolve', async () => {
        await mount();
        await tab.click('[data-block-id="c"]');
        await tab.evaluate(`(() => {
          const { el, ops } = window.__r6;
          ops.length = 0;
          el.accept = () => new Promise((r) => { window.__r6.finish = r; });
        })()`);
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        // The canvas is one Tab stop, so one Shift+Tab leaves it.
        await shiftTab();

        const beforeResolve = await tab.evaluate(`(() => {
          const a = document.activeElement;
          return {
            blockId: a?.getAttribute?.('data-block-id') ?? null,
            frameVal: a?.closest?.('ui-segmented-control-item')?.getAttribute?.('value') ?? null,
          };
        })()`);
        assert.equal(beforeResolve.blockId, null);
        assert.equal(beforeResolve.frameVal, 'wide', 'Shift+Tab from C should focus Wide control');

        const afterResolve = await tab.evaluate(`(async () => {
          const { el, ops, finish } = window.__r6;
          el.accept = null;
          finish({ rev: '1' });
          await new Promise((r) => setTimeout(r, 20));
          const a = document.activeElement;
          return {
            blockId: a?.getAttribute?.('data-block-id') ?? null,
            frameVal: a?.closest?.('ui-segmented-control-item')?.getAttribute?.('value') ?? null,
            rev: el.rev,
            opsCount: ops.length,
            cArea: el.section.layout.frames.wide.places.c.area,
          };
        })()`);

        assert.equal(afterResolve.rev, '1');
        assert.equal(afterResolve.opsCount, 1);
        assert.deepEqual(afterResolve.cArea, [4, 3, 7, 9]);
        assert.equal(afterResolve.blockId, null, 'resolving deferred C move must not jump focus to block A');
        assert.equal(afterResolve.frameVal, 'wide', 'focus must stay on Wide frame control');

        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        const afterArrow = await tab.evaluate(`(() => {
          const { el, ops } = window.__r6;
          return {
            opsCount: ops.length,
            rev: el.rev,
            aArea: el.section.layout.frames.wide.places.a.area,
          };
        })()`);

        assert.equal(afterArrow.opsCount, 1, 'ArrowRight on Wide must not emit a canvas move');
        assert.equal(afterArrow.rev, '1');
        assert.deepEqual(afterArrow.aArea, [1, 2, 4, 8], 'block A must not move');
      });

      test('Reparenting into a same-origin iframe preserves focus, focusBlock, and ArrowRight', async () => {
        await mount();
        await tab.click('[data-block-id="c"]');
        await tab.evaluate(`(() => {
          const { el, ops } = window.__r6;
          ops.length = 0;
          window.__r6.calls = 0;
          el.accept = () => {
            window.__r6.calls += 1;
            return new Promise((r) => { window.__r6.finish = r; });
          };
        })()`);
        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

        const afterResolve = await tab.evaluate(`(async () => {
          const { el, ops, finish } = window.__r6;
          const frame = document.createElement('iframe');
          frame.style.width = '1000px';
          frame.style.height = '600px';
          document.getElementById('mount').append(frame);
          const idoc = frame.contentDocument;
          idoc.body.append(el);
          window.__r6.idoc = idoc;
          frame.contentWindow.focus();
          el.querySelector('[data-block-id="c"]').focus();
          const beforeId = idoc.activeElement?.getAttribute?.('data-block-id') ?? null;

          finish({ rev: '1' });
          await new Promise((r) => setTimeout(r, 20));
          const afterResolveId = idoc.activeElement?.getAttribute?.('data-block-id') ?? null;

          idoc.activeElement?.blur?.();
          const focusedOk = el.focusBlock('c');
          const afterFocusBlockId = idoc.activeElement?.getAttribute?.('data-block-id') ?? null;

          el.accept = () => { window.__r6.calls += 1; return { rev: '2' }; };
          return {
            beforeId,
            afterResolveId,
            focusedOk,
            afterFocusBlockId,
            rev: el.rev,
            opsCount: ops.length,
            cArea: el.section.layout.frames.wide.places.c.area,
          };
        })()`);

        assert.equal(afterResolve.beforeId, 'c');
        assert.equal(afterResolve.afterResolveId, 'c', 'deferred resolve in iframe must keep focus on C');
        assert.equal(afterResolve.focusedOk, true);
        assert.equal(afterResolve.afterFocusBlockId, 'c', 'focusBlock(c) must focus C inside iframe');
        assert.equal(afterResolve.rev, '1');
        assert.equal(afterResolve.opsCount, 1);
        assert.deepEqual(afterResolve.cArea, [4, 3, 7, 9]);

        await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
        const afterArrow = await tab.evaluate(`(() => {
          const { el, ops, idoc, calls } = window.__r6;
          return {
            calls,
            rev: el.rev,
            opsCount: ops.length,
            activeId: idoc.activeElement?.getAttribute?.('data-block-id') ?? null,
            cArea: el.section.layout.frames.wide.places.c.area,
          };
        })()`);

        assert.equal(afterArrow.calls, 2, 'ArrowRight inside iframe must invoke acceptor');
        assert.equal(afterArrow.rev, '2');
        assert.equal(afterArrow.opsCount, 2);
        assert.equal(afterArrow.activeId, 'c');
        assert.deepEqual(afterArrow.cArea, [4, 4, 7, 10]);
      });
    });
  });
});
