// On a phone the Email preview's Gmail size line wraps. It is two sentences, so it breaks between them: no line
// starts or ends on a separator, in light and dark.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { until } from '../test-support/look-tab.mjs';

const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const BUDGET = '#mail-preview [data-slot=agility-mail-budget]';
const SHOWN = /^Gmail message size: .* clipped/;
const WORDS = /^Gmail message size: [\d.]+ KB of 100 KB\. Won’t be clipped\.$/;

// The rendered lines of the budget's text, read from each character's box.
const LINES = `(() => {
  const text = document.querySelector(${JSON.stringify(BUDGET)}).firstChild;
  const range = document.createRange(), lines = [];
  let top;
  for (let at = 0; at < text.data.length; at++) {
    range.setStart(text, at); range.setEnd(text, at + 1);
    const box = range.getClientRects()[0];
    if (!box) continue;
    if (top === undefined || box.top > top + 2) { lines.push(''); top = box.top; }
    lines[lines.length - 1] += text.data[at];
  }
  return lines.map((line) => line.trim());
})()`;

test('the Gmail size line wraps between its sentences at 390 px', { timeout: 60000, skip: !findChrome() },
  async (t) => {
    const server = await startDevServer(0);
    let port, pid, tab;
    t.after(async () => {
      try {
        if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
      } finally {
        try {
          if (port !== undefined) await stopOwnedChrome(port, pid);
        } finally { await server.close(); }
      }
    });
    port = await freePort();
    equal(await chromeUp(port), false);
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { send, evaluate, click } = tab;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
    for (const scheme of ['light', 'dark']) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
      await until(() => evaluate(`document.readyState === 'complete'
        && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false), Boolean);
      await evaluate(`document.querySelector(${JSON.stringify(EMAIL)}).scrollIntoView({ block: 'center' })`);
      await click(EMAIL);
      const words = await until(() => evaluate(`document.querySelector(${JSON.stringify(BUDGET)})?.textContent`),
        (text) => SHOWN.test(text ?? ''));
      await evaluate(`document.querySelector(${JSON.stringify(BUDGET)}).scrollIntoView({ block: 'center' })`);
      const lines = await evaluate(LINES);
      ok(lines.length >= 2, `${scheme}: the line wraps at 390 px, so there is a break to check: ${lines}`);
      equal(lines.join(' '), words, scheme);
      const dangling = lines.filter((line) => /^[·•|–—]|[·•|–—]$/.test(line));
      deepEqual(dangling, [], `${scheme}: no line starts or ends on a separator`);
      ok(WORDS.test(words), `${scheme}: two sentences: ${words}`);
      deepEqual(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true, scheme);
    }
  });
