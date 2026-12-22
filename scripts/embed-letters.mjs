// How many letters an author loses when the editor stands in somebody else's page (test-support/embed-host.mjs), in a
// real Chrome: 34 letters in each place, at a person's speed and fast, over saves that are slow, refused or lost.
//   node --test scripts/embed-letters.mjs
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { embedHost } from '../test-support/embed-host.mjs';
import { startTestChrome } from './lib/chrome.mjs';

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGH', SDK = ['each', 'second'];
const FORM = `document.querySelector('[aria-label="Edit paragraph"][role=group] textarea')`;
const button = (/** @type {string} */ label) =>
  `document.querySelector('ui-button[aria-label="${label}"] [data-slot=button]')`;

/** @typedef {{ host: string, spot: string, gap: number, delay: number, more?: string }} Run */
/** @type {Run[]} */ const runs = [];
for (const host of ['readonly', 'acceptor', 'accept']) {
  const spots = SDK.includes(host) ? ['paragraph', 'heading', 'form', 'field'] : ['paragraph', 'heading'];
  for (const spot of spots) {
    for (const gap of [110, 15]) for (const delay of [0, 300, 3000]) runs.push({ host, spot, gap, delay });
    for (const more of ['fate=refused', 'fate=lost', 'back', 'redraw', 'moves']) if (more !== 'back' || !host.startsWith('accept'))
      runs.push({ host, spot, gap: 110, delay: 1000, more });
  }
  for (const more of ['wrap=form', 'wrap=editable', 'focus']) runs.push({ host, spot: 'paragraph', gap: 110, delay: 300, more });
}

/** @param {number} port @param {string} url @param {Run} run */
async function write(port, url, { host, spot, gap, delay, more = '' }) {
  const tab = await openTab(port), { send, evaluate } = tab, { press } = keyboard(tab);
  const soon = async (/** @type {string} */ code, ms = 8000) => {
    for (const end = performance.now() + ms; performance.now() < end; await sleep(40))
      if (await evaluate(code).catch(() => false)) return true;
    return false;
  };
  const pressOn = async (/** @type {string} */ find, times = 1) => {
    const at = await evaluate(`(() => { const el = ${find}; if (!el) return null; el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect(); return { x: r.left + 6, y: r.top + r.height / 2 }; })()`);
    assert.ok(at, `there is ${find}`);
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount });
      await sleep(120);
    }
  };
  let during = null;
  const writing = `!!document.activeElement.closest('[data-slot=agility-text]')`;
  const block = (/** @type {string} */ id) => `document.querySelector('[data-block-id=${id}] :is(h1, h2, p)')`;
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `${url}?host=${host}&delay=${delay}&${more}` });
    if (!await soon('window.ready === true')) return { lost: 'the page does not open', log: await evaluate('window.log') };
    let moved = false;
    /** @type {Promise<void>[]} */ const keys = [];
    let typedBefore = false;
    const type = async (/** @type {string} */ words) => {
      const start = performance.now();
      for (const [i, c] of [...words].entries()) {
        await sleep(Math.max(0, start + i * gap - performance.now()));
        keys.push(press(c === '\n' ? 'Enter' : c));
        if (i !== 17 || typedBefore) continue;
        if (more === 'moves') await evaluate('move()');
        if (more === 'focus') { await Promise.all(keys); moved = await evaluate(`document.querySelector('#search').focus(), true`); }
      }
      await Promise.all(keys);
    };
    if (spot === 'paragraph') {
      await pressOn(block('p1'), 2);
      if (!await soon(writing)) return { lost: 'no text opens' };
      await press('End');
      const parts = [LETTERS.slice(0, 8), LETTERS.slice(8, 16), LETTERS.slice(16, 24), LETTERS.slice(24)];
      // A page that waits a second saves only once the author rests.
      if (host === 'second') { await type(`${parts.shift()}\n`); during = await soon('log.underway > 0', 3000); }
      await type(parts.join('\n'));
    } else {
      // Another paragraph is on its way when the author starts here.
      await pressOn(block('p2'), 2);
      if (!await soon(writing)) return { lost: 'no text opens' };
      await press('.');
      await press('Escape');
      if (host === 'second') during = await soon('log.underway > 0', 3000);
      if (spot === 'heading') {
        await pressOn(block('h1'), 2);
        if (!await soon(writing, 1500)) return { lost: 'no text opens while it saves' };
      } else if (spot === 'form') {
        await pressOn(block('p1'));
        await pressOn(button('Edit paragraph'));
        if (!await soon(`!!${FORM}`, 1500)) return { lost: 'the form does not open while it saves' };
      } else {
        await pressOn(block('p1'));
        await evaluate(`document.querySelector('#editor input[aria-label="Field title"]')?.focus()`);
        if (!await soon(`document.activeElement.ariaLabel === 'Field title'`, 1500)) return { lost: 'no field takes words' };
      }
      await press('End');
      await type(LETTERS);
    }
    const saves = await evaluate('log.saves');
    const count = (/** @type {string} */ words) => [...LETTERS].filter((c) => words.includes(c)).length;
    // Only what was typed: the words that stood there before are taken away.
    const typed = (/** @type {string} */ words) => count(words.replace(/Lamp notes|The lamp stands here\.|A drawer holds string\.|\n/g, ''));
    const screen = `[...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')].map((block) =>
      [...block.querySelectorAll('h1, p')].map((el) => el.querySelector('textarea')?.value ?? el.innerText).join('')).join('')
      + (document.querySelector('#editor input[aria-label="Field title"]')?.value ?? '')`;
    const search = await evaluate(`document.querySelector('#search').value`);
    const seen = typed(await evaluate(screen));
    if (spot === 'form') await pressOn(button('Apply paragraph')).catch(() => {});
    else if (spot !== 'field') await press('Escape');
    for (let quiet = 0, last = ''; quiet < 12; await sleep(150)) {
      const now = JSON.stringify(await evaluate(`[log.saves, log.underway, document.querySelector('#state').textContent]`));
      quiet = now === last && !(await evaluate('log.underway')) ? quiet + 1 : 0;
      last = now;
    }
    const words = `.blocks.map((block) => block.heading ?? (typeof block.text === 'string' ? block.text
      : JSON.stringify(block.content ?? block.text))).join('')`;
    const page = spot === 'field' ? typed(await evaluate(screen)) : typed(await evaluate(`editor.section${words}`));
    const chars = spot === 'field' ? null : (await evaluate(`editor.section${words}`)).replace(/Lamp notes|The lamp stands here\.|A drawer holds string\.|\./g, '').length;
    const stored = spot === 'field' ? null : typed(await evaluate(`stored${words}`));
    return { seen, page, chars, stored, during, saves, search, moved, said: await evaluate(`document.querySelector('#state').textContent`),
      unsaved: await evaluate('window.app ? app.unsaved : null'), log: await evaluate('log') };
  } finally { await tab.close().catch(() => {}); }
}

const LANES = 4;
describe('letters in somebody else’s page', { concurrency: LANES }, () => {
  for (let lane = 0; lane < LANES; lane++) test(`lane ${lane + 1}`, { timeout: 840000 }, async (t) => {
    const port = await freePort(), host = await embedHost();
    t.after(() => host.close());
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (const run of runs.filter((_, i) => i % LANES === lane)) {
      const found = await write(port, host.url, run).catch((error) => ({ lost: `stopped: ${error.message}` }));
      t.diagnostic(`EMBED ${JSON.stringify({ ...run, ...found })}`);
    }
  });
});
