// The Terminal width field fits four choices on one row, at 1440 and at 390: short labels, "48 · 80 · 100 · 120",
// each named with its unit, never wrapped by a fixed 256 px field, and the field fits the window.
import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const FIELD = '#tui-preview ui-field:has(> ui-segmented-control)';

async function until(read, what) {
  const deadline = AbortSignal.timeout(15000);
  for (;;) {
    if (await read().catch(() => false)) return;
    if (deadline.aborted) fail(`Timed out waiting for ${what}.`);
    await setTimeout(50);
  }
}

test('the Terminal width field fits its choices on one row and in the window at 1440 and at 390', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try {
      if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { send, evaluate, click } = tab;
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete' && document.fonts.status === 'loaded'
      && document.querySelector('bp-agility')?.readOnly === false`), 'the editor');
    await evaluate(`document.querySelector(${JSON.stringify(TERMINAL)}).scrollIntoView({ block: 'nearest' })`);
    await click(TERMINAL);
    await until(() => evaluate(`!!document.querySelector(${JSON.stringify(FIELD)})?.checkVisibility()`), 'Terminal');
    const look = await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(FIELD)});
      const items = [...field.querySelectorAll('ui-segmented-control-item')]
        .map((item) => item.getBoundingClientRect());
      const box = field.getBoundingClientRect();
      return { tops: [...new Set(items.map(({ top }) => Math.round(top)))].length, width: box.width,
        right: Math.max(...items.map(({ right }) => right)), fieldRight: box.right, window: innerWidth };
    })()`);
    equal(look.tops, 1, `all four widths on one row at ${width}: ${JSON.stringify(look)}`);
    if (width === 1440) ok(look.width !== 256, `the field fits its content, not 256 px: ${JSON.stringify(look)}`);
    ok(look.right <= look.fieldRight + 0.5 && look.fieldRight <= look.window, `${width}: ${JSON.stringify(look)}`);
    deepEqual(await evaluate(`[...document.querySelectorAll('${FIELD} ui-segmented-control-item')]
      .map((item) => [item.textContent.trim(), item.getAttribute('aria-label')])`),
    [['48', '48 characters'], ['80', '80 characters'], ['100', '100 characters'], ['120', '120 characters']]);
  }
});
