import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { freePort } from '../test-support/chrome-env.mjs';

const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const IMAGES = '#mail-preview [aria-label="Load images"] [data-slot=button]';

async function until(read, what) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await read().catch(() => false)) return;
    await setTimeout(50);
  }
  assert.fail(`Timed out waiting for ${what}.`);
}

// Where the email is drawn after choosing Email, and at what size.
const MEASURE = `(() => {
  const region = document.getElementById('mail-preview');
  const box = (slot) => region.querySelector('[data-slot=agility-mail-' + slot + ']').getBoundingClientRect();
  const stage = box('stage');
  const frame = region.querySelector('iframe');
  return {
    focus: document.activeElement.id, scrollY: Math.round(scrollY), top: region.getBoundingClientRect().top > -1,
    stageInView: stage.top >= 0 && stage.top < innerHeight / 2,
    width: Math.round(frame.getBoundingClientRect().width), scaled: frame.style.transform !== '',
    beside: box('sheet').left > region.querySelector('[data-slot=segmented-control]').getBoundingClientRect().right,
    sideways: document.documentElement.scrollWidth - innerWidth,
  };
})()`;

test('choosing Email shows the desktop email at 100% in view beside its controls', {
  timeout: 120000, skip: !findChrome(),
}, async (t) => {
  const port = await freePort();
  assert.equal(await chromeUp(port), false);
  const server = await startDevServer(0);
  let pid, tab;
  // Chrome closes on a pass, a failure or a timeout; a hung tab cannot hold it open.
  t.after(async () => {
    try {
      if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]);
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startChrome(port, { signal: t.signal });
  tab = await openTab(port);
  const { send, evaluate, click } = tab;

  const open = async (width, height, scheme) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete'
      && document.querySelector('bp-agility')?.readOnly === false
      && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`), 'the editor');
    assert.equal(await evaluate('scrollY'), 0);
    await click(EMAIL);
    await until(() => evaluate(`document.activeElement.id === 'mail-preview-heading'
      && !!document.querySelector('#mail-preview iframe')?.srcdoc`), 'the email');
    return evaluate(MEASURE);
  };

  // The email sits right under the header, by the switch: choosing it scrolls at most to the preview's top.
  for (const [width, scheme] of [[1280, 'light'], [1440, 'dark'], [1920, 'light']]) {
    const shown = await open(width, 900, scheme);
    assert.deepEqual({ ...shown, scrollY: undefined }, {
      focus: 'mail-preview-heading', scrollY: undefined, top: true, stageInView: true, width: 600, scaled: false,
      beside: true, sideways: 0,
    }, `${width} px ${scheme}`);
    await click(IMAGES);
    await until(() => evaluate(`!document.querySelector('#mail-preview iframe').srcdoc.includes("img-src 'none'")`),
      'images to load');
    assert.deepEqual(await evaluate(`[${MEASURE}.width, ${MEASURE}.sideways]`), [600, 0], 'Load images keeps 600 px');
  }

  // A window tall enough to show the email where it is: choosing Email does not scroll.
  assert.deepEqual(await open(1280, 3000, 'light'), {
    focus: 'mail-preview-heading', scrollY: 0, top: true, stageInView: true, width: 600, scaled: false, beside: true,
    sideways: 0,
  });

  // A phone: the parts stack, the heading stays in view, and the email scales to fit without sideways scrolling.
  const { focus, top, width, scaled, beside, sideways } = await open(375, 812, 'dark');
  assert.equal(await evaluate(`(() => {
    const { top, bottom } = document.activeElement.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight;
  })()`), true, 'focused Email heading is in view');
  assert.deepEqual({ focus, top, width: width < 375, scaled, beside, sideways }, {
    focus: 'mail-preview-heading', top: true, width: true, scaled: true, beside: false,
    sideways: 0,
  });
});
