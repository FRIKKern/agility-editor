// Headless Chrome re-entrancy regressions for <bp-agility> (toolbar focus preservation & iframe reparenting):
// 1. Deferred ArrowRight on C + Shift+Tab 3x to Wide frame control: resolving at rev '1' moves C, keeps focus on
//    Wide (not block A), and a subsequent ArrowRight does not move A.
// 2. Reparenting into a same-origin <iframe> while deferred ArrowRight on C is pending: resolving keeps focus on C
//    in the iframe, focusBlock('c') focuses C in the iframe, and ArrowRight invokes accept and emits ops.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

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

const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> toolbar focus & same-origin iframe reparenting in Chrome', { skip }, () => {
  /** @type {number} */ let port;
  /** @type {number | null} */ let pid = null;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */ let srv = null;
  /** @type {Awaited<ReturnType<typeof openTab>> | null} */ let tab = null;

  before(async () => {
    port = await freePort();
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port);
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
    if (tab) await tab.close();
    if (srv) await srv.close();
    if (!pid) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    for (let i = 0; i < 50 && await chromeUp(port); i++) await new Promise((r) => setTimeout(r, 100));
    rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  });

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

  test('1. Deferred ArrowRight on C + Shift+Tab 3x to Wide keeps focus on Wide after resolve', async () => {
    await mount();
    await tab.click('[data-block-id="c"]');
    await tab.evaluate(`(() => {
      const { el, ops } = window.__r6;
      ops.length = 0;
      el.accept = () => new Promise((r) => { window.__r6.finish = r; });
    })()`);
    await tab.key('ArrowRight');
    await shiftTab();
    await shiftTab();
    await shiftTab();

    const beforeResolve = await tab.evaluate(`(() => {
      const a = document.activeElement;
      return {
        blockId: a?.getAttribute?.('data-block-id') ?? null,
        frameVal: a?.closest?.('ui-segmented-control-item')?.getAttribute?.('value') ?? null,
      };
    })()`);
    assert.equal(beforeResolve.blockId, null);
    assert.equal(beforeResolve.frameVal, 'wide', 'Shift+Tab 3x from C should focus Wide control');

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
    assert.deepEqual(afterResolve.cArea, [5, 3, 8, 9]);
    assert.equal(afterResolve.blockId, null, 'resolving deferred C move must not jump focus to block A');
    assert.equal(afterResolve.frameVal, 'wide', 'focus must stay on Wide frame control');

    await tab.key('ArrowRight');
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

  test('2. Reparenting into a same-origin iframe preserves focus, focusBlock, and ArrowRight', async () => {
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
    await tab.key('ArrowRight');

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
    assert.deepEqual(afterResolve.cArea, [5, 3, 8, 9]);

    await tab.key('ArrowRight');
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
    assert.deepEqual(afterArrow.cArea, [5, 4, 8, 10]);
  });
});
