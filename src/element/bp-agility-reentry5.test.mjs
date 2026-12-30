// Headless Chrome re-entrancy regressions for <bp-agility> (reentrant select ordering & deferred refocus):
// 1. Lift A, move right, focus B with editor select listener calling focusBlock('c'): parent sees ['b'] then ['c'],
//    C stays focused/selected, and ArrowRight moves C.
// 2. Native click on B with two editor select listeners where listener 1 calls focusBlock('c'): listener 2 sees
//    ['b'] then ['c'] (no inversion).
// 3. Deferred ArrowRight on C followed by Tab to an external ui-button: resolving acceptance emits ops at rev '1'
//    and keeps focus on the external ui-button.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

/** CDP's Alt bit: Alt+arrows move a block, plain arrows move focus between blocks. */
const ALT_BIT = 1;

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

describe('<bp-agility> reentrant select ordering & deferred external-focus regressions in Chrome', { skip }, () => {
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

  const mount = (withAfterBtn = false) => tab.evaluate(`(async () => {
    const root = document.getElementById('mount');
    root.replaceChildren();
    const wrap = document.createElement('div');
    const el = document.createElement('bp-agility');
    el.setAttribute('frame', 'wide');
    const parentSelects = [], ops = [];
    wrap.addEventListener('bp-agility:select', (e) => parentSelects.push(e.detail.ids));
    el.addEventListener('bp-agility:ops', (e) => ops.push(e.detail));
    wrap.append(el);
    let afterBtn = null;
    if (${JSON.stringify(withAfterBtn)}) {
      const host = document.createElement('ui-button');
      afterBtn = document.createElement('span');
      afterBtn.dataset.slot = 'button';
      afterBtn.id = 'ext-after';
      afterBtn.textContent = 'Outside action';
      host.append(afterBtn);
      wrap.append(host);
    }
    root.append(wrap);
    window.__r5 = { el, wrap, afterBtn, parentSelects, ops };
    el.section = ${JSON.stringify(S3)};
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);

  test('1. Lift A + ArrowRight + focus to B: select listener focusing C keeps parent order [b] then [c]', async () => {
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

  test('2. Native click on B with two select listeners: second listener sees [b] then [c]', async () => {
    await mount();
    await tab.chooseBlock('[data-block-id="a"]');
    await tab.evaluate(`(() => {
      const { el, parentSelects } = window.__r5;
      parentSelects.length = 0;
      const second = [];
      window.__r5.second = second;
      el.addEventListener('bp-agility:select', (e) => {
        if (e.detail.ids[0] === 'b') el.focusBlock('c');
      });
      el.addEventListener('bp-agility:select', (e) => second.push(e.detail.ids));
    })()`);
    await tab.click('[data-block-id="b"]');

    const res = await tab.evaluate(`(() => {
      const { el, parentSelects, second } = window.__r5;
      return {
        second,
        parentSelects,
        activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        selected: el.selected,
      };
    })()`);

    assert.deepEqual(res.second, [['b'], ['c']], 'second editor listener must see [b] before [c]');
    assert.deepEqual(res.parentSelects, [['b'], ['c']], 'parent listener must see [b] before [c]');
    assert.equal(res.activeId, 'c');
    assert.deepEqual(res.selected, ['c']);
  });

  test('3. Deferred ArrowRight on C + Tab outside keeps external focus after resolve', async () => {
    await mount(true);
    await tab.click('[data-block-id="c"]');
    await tab.evaluate(`(() => {
      const { el, ops } = window.__r5;
      ops.length = 0;
      el.accept = () => new Promise((r) => { window.__r5.finish = r; });
    })()`);
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    await tab.key('Tab');

    const beforeResolve = await tab.evaluate(`document.activeElement?.id ?? null`);
    assert.equal(beforeResolve, 'ext-after', 'Tab from last block C should focus external button');

    const res = await tab.evaluate(`(async () => {
      const { el, ops, finish } = window.__r5;
      finish({ rev: '1' });
      await new Promise((r) => setTimeout(r, 20));
      return {
        activeId: document.activeElement?.id ?? null,
        activeBlock: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        rev: el.rev,
        ops,
        cArea: el.section.layout.frames.wide.places.c.area,
      };
    })()`);

    assert.equal(res.activeId, 'ext-after', 'resolving deferred move must not steal focus from external button');
    assert.equal(res.activeBlock, null);
    assert.equal(res.rev, '1');
    assert.equal(res.ops.length, 1);
    assert.equal(res.ops[0].rev, '1');
    assert.deepEqual(res.cArea, [4, 3, 7, 9]);
  });
});
