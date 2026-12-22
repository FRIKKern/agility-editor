// The standalone header keeps publishing in one place, in headless Chrome against the dev server at 390, 768, 1280
// and 1920: Check page then Publish request, side by side; Publish request waits, with its reason shown, until a clean
// check; Reset waits in More, never beside Check page; Undo and Redo sit in the editor's bar right over the canvas,
// and Screen size stays visible. The page begins at most 112 px down, 160 at 390, with the viewport tools
// behind View, which opens them in one row. Tab walks the controls in the order they are drawn. With
// AGILITY_EVIDENCE_DIR set it runs in light and dark and saves <what>-<width>-<scheme>.png there.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { MORE } from '../test-support/reset.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { VIEW } from '../test-support/view-tools.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const WINDOWS = [[390, 844], [768, 1024], [1280, 800], [1920, 1080]];
const SCHEMES = DIR ? ['light', 'dark'] : ['light'];
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

// Where each part is drawn, and what the editor's bar holds.
const LAYOUT = `(() => {
  const box = (node) => {
    if (!node || !node.getClientRects().length) return null;
    const { left, top, right, bottom } = node.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  const bar = document.querySelector('bp-agility > [data-slot=agility-bar]');
  const publish = ${q(PUBLISH)};
  const note = document.getElementById(publish.getAttribute('aria-describedby'));
  return {
    check: box(${q(CHECK)}), publish: box(publish), reset: box(${q('#reset [data-slot=button]')}),
    more: box(${q(MORE)}), canvas: box(${q('[data-slot=agility-canvas]')}), bar: box(bar),
    undo: box(${q('ui-button[aria-label=Undo] [data-slot=button]')}),
    redo: box(${q('ui-button[aria-label=Redo] [data-slot=button]')}),
    pairInNav: ${q('#check')}.nextElementSibling?.contains(publish) && !!publish.closest('.top nav'),
    editsInBar: ['Undo', 'Redo'].every((name) => bar.querySelector('ui-button[aria-label=' + name + ']'))
      && !!bar.querySelector(${JSON.stringify(VIEW)}),
    frame: box(bar.querySelector('ui-segmented-control[role=radiogroup][aria-label="Screen size"]')),
    publishDisabled: publish.getAttribute('aria-disabled'), reason: note?.textContent,
    found: box(${q('.top [data-slot=agility-found]')}),
    heights: [...document.querySelectorAll('.top [data-slot=button], .top [data-slot=popover-trigger], '
      + '.top [data-slot=segmented-control], [data-slot=agility-bar] [data-slot=button], '
      + '[data-slot=agility-bar] > [data-slot=segmented-control]')].filter((node) => node.getClientRects().length)
      .map((node) => node.getBoundingClientRect().height),
    // How far from Redo to View, and from the surfaces to Live page: no hole in either row.
    holes: [[${q('ui-button[aria-label=Redo] [data-slot=button]')}, ${q(VIEW)}],
      [${q('.top [data-slot=segmented-control]')}, ${q('.top a[href="/live"]')}]].map(([a, b]) =>
      b.checkVisibility() ? Math.round(b.getBoundingClientRect().left - a.getBoundingClientRect().right) : 0),
    edges: [${q('.top h1')}, bar.querySelector('ui-segmented-control')].map((node) => box(node).left),
    expanded: ${q(VIEW)}.getAttribute('aria-expanded'),
    widths: [...document.querySelectorAll('[data-slot=agility-view] [aria-label="Preview width"] [value]')].map(box),
    page: document.documentElement.scrollWidth - innerWidth,
  };
})()`;

// Each Tab stop from + Block to the canvas: its name and where it is drawn.
const STOP = `(() => {
  const node = document.activeElement;
  const { left, top, right, bottom } = node.getBoundingClientRect();
  const name = node.closest('ui-button')?.getAttribute('aria-label') ?? node.getAttribute('aria-label')
    ?? node.textContent.trim();
  return { name, block: node.closest('[data-slot=agility-canvas]') !== null, left, top, right, bottom };
})()`;

/** Drawn later in reading order: on the same row and to the right, or on a lower row. */
const follows = (a, b) => (b.top < a.bottom && b.bottom > a.top && b.left >= a.right - 1) || b.top >= a.bottom - 1;

test('Check page and Publish request are one pair, and the editor controls fit the top third at 390',
  { skip: !findChrome(), timeout: DIR ? 600000 : 300000 }, async (t) => {
    const port = await freePort();
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, click, key } = tab;
    const until = async (condition, what) => {
      for (let i = 0; i < 1500; i++) {
        if (await evaluate(condition).catch(() => false)) return;
        await pause(40);
      }
      assert.fail(`Timed out: ${what}`);
    };
    const settle = () => evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');

    for (const [width, height] of WINDOWS) {
      for (const scheme of SCHEMES) {
        const at = `${width} ${scheme}`;
        const shot = async (what) => {
          if (!DIR) return;
          await settle();
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          await writeFile(join(DIR, `${what}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
        };
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        await fetch(new URL('/api/reset', server.url), { method: 'POST' });
        assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await until(`document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
          && !!customElements.get('ui-popover') && !!${q(VIEW)}
          && !${q('[data-slot=agility-surface-parity]')}?.hasAttribute('aria-busy')`, `${at} editor ready`);
        await evaluate('document.fonts.ready');
        await settle();

        const first = await evaluate(LAYOUT);
        assert.equal(first.pairInNav, true, `${at}: Publish request follows Check page in the page nav`);
        assert.ok(Math.abs(first.publish.top - first.check.top) < 1, `${at}: one row ${JSON.stringify(first)}`);
        const between = first.publish.left - first.check.right;
        assert.ok(between >= 0 && between <= 16, `${at}: Publish request is beside Check page (${between} px)`);
        assert.deepEqual([first.publishDisabled, first.reason], ['true', 'Run Check page first'],
          `${at}: Publish request waits for a check and says why`);
        // "Not checked yet" shows the reason beside the pair, or in the bar's line where the header has no room.
        if (width >= 1000) {
          assert.ok(first.found.right <= first.check.left && first.check.left - first.found.right <= 16, at);
        }
        assert.ok(first.heights.length >= 8 && first.heights.every((high) => Math.abs(high - 36) < 1),
          `${at}: one height ${first.heights}`);
        assert.ok(first.holes.every((gap) => gap >= 0 && gap <= 20), `${at}: no hole in the rows ${first.holes}`);
        assert.ok(Math.abs(first.edges[0] - first.edges[1]) < 1, `${at}: one left edge ${first.edges}`);
        assert.equal(first.reset, null, `${at}: Reset is not drawn until More opens`);
        assert.equal(first.editsInBar, true, `${at}: Undo, Redo and View share the editor's bar`);
        assert.ok(first.bar.bottom <= first.canvas.top && first.canvas.top - first.bar.bottom <= 24,
          `${at}: the bar with Undo sits right over the canvas ${JSON.stringify([first.bar, first.canvas])}`);
        assert.ok(Math.abs(first.redo.top - first.undo.top) < 1 && first.redo.left >= first.undo.right - 1,
          `${at}: Redo follows Undo`);
        assert.ok(first.frame && first.frame.right > first.frame.left, `${at}: Screen size is visible`);
        assert.equal(first.page, 0, `${at}: no sideways scroll`);
        assert.equal(first.expanded, 'false', `${at}: the viewport tools start folded`);
        // 768 px has room for neither the header nor the bar with its messages in one row.
        const most = width === 768 ? 170 : width < 600 ? 160 : 112;
        assert.ok(first.canvas.top <= most, `${at}: the page begins at ${first.canvas.top}, not over ${most}`);
        await shot('first-load');

        // More holds Reset, under More and clear of Check page.
        await click(MORE);
        await until(`${q('#reset [data-slot=button]')}.getClientRects().length > 0`, `${at} More opens`);
        const more = await evaluate(LAYOUT);
        assert.ok(more.reset.top >= first.check.bottom,
          `${at}: Reset never sits beside Check page ${JSON.stringify([more.reset, first.check])}`);
        await shot('more');
        await key('Escape');
        await until(`${q('#reset [data-slot=button]')}.getClientRects().length === 0`, `${at} More closes`);

        // View opens the tools, the five widths on one row.
        await click(VIEW);
        await until(`${q(VIEW)}.getAttribute('aria-expanded') === 'true'`, `${at} View opens`);
        const open = await evaluate(LAYOUT);
        assert.equal(open.widths.length, 5);
        assert.ok(open.widths.every((box) => box && Math.abs(box.top - open.widths[0].top) < 1),
          `${at}: the widths keep one row ${JSON.stringify(open.widths)}`);
        assert.equal(open.page, 0, `${at}: the open tools fit the window`);
        await shot('view-open');
        assert.equal(open.canvas.top, first.canvas.top, `${at}: opening View moves nothing`);
        await click(VIEW);
        await until(`${q(VIEW)}.getAttribute('aria-expanded') === 'false'`, `${at} View folds`);

        await evaluate('scrollTo(0, 0)');
        await click(CHECK);
        await until(`${q(PUBLISH)}.getAttribute('aria-disabled') !== 'true'`, `${at} a clean check`);
        // Check page moves focus to the Proof result, scrolling it into view; the layout itself stays put.
        await evaluate('scrollTo(0, 0)');
        const checked = await evaluate(LAYOUT);
        assert.equal(checked.canvas.top, first.canvas.top, `${at}: enabling Publish request moves nothing`);
        await shot('after-check');

        // Tab walks the header and the editor's bar in the order they are drawn.
        if (scheme !== 'light') continue;
        await evaluate(`${q('.top [data-slot=agility-block-popover] button')}.focus()`);
        const stops = [await evaluate(STOP)];
        while (!stops.at(-1).block && stops.length < 20) {
          await key('Tab');
          stops.push(await evaluate(STOP));
        }
        const names = stops.filter(({ block }) => !block).map(({ name }) => name);
        t.diagnostic(`${at}: ${names.join(' → ')}`);
        // After a clean check, Publish request stays beside Check page, and the result carries one of its own.
        const order = ['+ Block', 'Web', ...(width >= 1000 ? ['Live page'] : []), 'More', 'Check page',
          'Publish request', width < 600 ? 'Compact' : 'Wide', 'View'];
        assert.deepEqual(names.slice(0, order.length), order, `${at}: ${names.join(' → ')}`);
        const under = `${q('#proof-status')}.nextElementSibling?.dataset.slot`;
        assert.equal(await evaluate(under), 'agility-publish-here', `${at}: a Publish request follows the result`);
        stops.slice(0, -1).forEach((stop, i) => {
          assert.ok(follows(stop, stops[i + 1]), `${at}: ${stop.name} → ${stops[i + 1].name} goes backwards`);
        });
      }
    }
  });
