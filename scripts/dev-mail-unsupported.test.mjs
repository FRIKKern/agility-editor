import { deepEqual, equal, fail, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { mailBodyIn } from '../test-support/mail-frame.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_MAIL_OMISSION_CAPTURES;
const DIFFERENCES = '#mail-preview [data-slot=agility-surface-differences]';
const OMITTED = [['Divider', 'xq-divider'], ['Video', 'xq-video']];
const email = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const mode = (value) => `#mail-preview [aria-label="Preview width"] ui-segmented-control-item[value=${value}]`;
const show = (label) => `${DIFFERENCES} ui-button[aria-label="Show ${label} on the Web canvas"] [data-slot=button]`;

async function until(read, matches) {
  const deadline = Date.now() + 10000;
  for (;;) {
    const actual = await read();
    if (matches(actual)) return actual;
    if (Date.now() >= deadline) fail(`Unexpected value: ${JSON.stringify(actual)}`);
    await pause(50);
  }
}

test('the every-block draft renders Email at both widths and can show omitted blocks on Web', {
  timeout: 60000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try {
      if (tab) await Promise.race([tab.close(), pause(2000, undefined, { ref: false })]);
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  const { section, fields } = everyBlockPage();
  const saved = await fetch(new URL('/api/draft', server.url), {
    method: 'PUT', body: JSON.stringify({ section, fields }), signal: AbortSignal.timeout(5000),
  });
  ok(saved.ok, await saved.text());

  pid = await startChrome(port, { waitMs: 15000 });
  tab = await openTab(port, { timeoutMs: 5000 });
  const { send, evaluate, click } = tab;
  await send('Page.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 2400, deviceScaleFactor: 1, mobile: false });
  equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  await until(() => evaluate(`document.readyState === 'complete'
    && document.querySelector('bp-agility')?.readOnly === false`), Boolean);
  const press = async (selector) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
    await click(selector);
  };
  await evaluate(`document.addEventListener('load', (event) => {
    if (event.target.matches?.('#mail-preview iframe') && event.target.srcdoc) {
      window.loadedMail = event.target.srcdoc;
    }
  }, true)`);
  await press(email);

  const readMail = () => evaluate(`(() => {
    const region = document.querySelector('#mail-preview');
    const frame = region.querySelector('[data-slot=agility-mail-content] iframe');
    const body = ${mailBodyIn()};
    const rows = [...region.querySelectorAll('${DIFFERENCES} li > span')].map((el) => el.textContent);
    return { status: region.querySelector('[data-slot=agility-mail-preview-panel] [role=status]')?.textContent,
      frame: frame?.closest('[hidden]') ? null : frame?.title, loaded: frame?.srcdoc === window.loadedMail, rows,
      content: body.textContent, drawn: [...body.querySelectorAll('[data-block-id]')].map((el) => el.dataset.blockId) };
  })()`);
  const capture = async (name) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    const clip = await evaluate(`(() => {
      const panel = document.querySelector('#mail-preview');
      panel.scrollIntoView({ block: 'start' });
      const box = panel.getBoundingClientRect();
      const stage = panel.querySelector('[data-slot=agility-mail-stage]').getBoundingClientRect();
      return { x: box.left + scrollX, y: box.top + scrollY, width: box.width,
        height: stage.bottom - box.top + 2, scale: 1 };
    })()`);
    await evaluate(`Promise.allSettled(document.querySelector('#mail-preview')
      .getAnimations({ subtree: true }).map((animation) => animation.finished))`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip });
    await writeFile(join(CAPTURES, `every-block-email-${name}-light.png`), Buffer.from(data, 'base64'));
  };

  for (const [name, label] of [['desktop', 'Desktop email (600 px)'], ['mobile', 'Mobile email (375 px)']]) {
    if (name === 'mobile') await press(mode(name));
    const drawn = await until(readMail, (view) => view.frame === label && view.loaded &&
      OMITTED.every(([block]) => view.rows.includes(`${block} — not sent in email`)));
    equal(drawn.status, 'Email preview ready.');
    ok(drawn.content.includes('Welcome') && drawn.content.includes('Card words.'));
    deepEqual(drawn.drawn.filter((id) => OMITTED.some(([, omitted]) => omitted === id)), []);
    await capture(name);
  }

  for (const [label, id] of OMITTED) {
    await press(show(label));
    await until(() => evaluate(`document.activeElement.closest('[data-block-id]')?.dataset.blockId`),
      (focused) => focused === id);
    await press(email);
    await until(() => evaluate(`!document.querySelector('#mail-preview').hidden`), Boolean);
  }
});
