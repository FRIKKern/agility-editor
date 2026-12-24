// An image whose address the web page refuses is a problem on Web, in headless Chrome against the dev server at
// 1440×900 and 390×844, light and dark. Check page by keyboard: the headline says "1 problem on Web" (never "Clean on
// Web") and gives the counts the note under it gives; Tab reaches the note's Show, with its ring, and Enter lands on
// the image's Image URL field, with its ring. A fixed address and the next check take the problem away. Set
// AGILITY_REFUSED_IMAGE_EVIDENCE to a folder to save each look there.
import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { SHOW_RESULT } from '../test-support/show-result.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

const EVIDENCE = process.env.AGILITY_REFUSED_IMAGE_EVIDENCE;
const CHECK = '#check [data-slot=button]';
const SHOW = '#proof-surfaces ui-button [data-slot=button]';
const IMAGE_URL = '[data-slot=agility-block-inspector] [name=src]';
const REFUSED = /^Image “[^”]+” has an address the web page can’t use\. Readers won’t see the picture\./;
const DEAD = /^Action “[^”]+” links to #/;
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const BACK = '[data-slot=agility-difference-return] [data-slot=button]';

/** The fields and headings Back to Proof's row cuts in half: each starts above the row's bottom and ends below it. */
const CUT = `(() => {
  const row = document.querySelector('.inspector > [data-slot=agility-difference-return]');
  if (!row) return [];
  const { bottom } = row.getBoundingClientRect();
  return [...document.querySelectorAll('.inspector :is(ui-field, h2, h3)')].filter((node) => {
    const box = node.getBoundingClientRect();
    return node.getClientRects().length && box.top < bottom - 1 && box.bottom > bottom + 1;
  }).map((node) => node.textContent.trim().slice(0, 40));
})()`;

/** Whether the focused element is the one drawn at its centre, not covered by the inspector's sheet. */
const ON_TOP = `(() => {
  const node = document.activeElement;
  const { left, right, top, bottom } = node.getBoundingClientRect();
  return node.contains(document.elementFromPoint((left + right) / 2, (top + Math.min(bottom, innerHeight)) / 2));
})()`;

async function until(read, what) {
  let value;
  for (let attempt = 0; attempt < 600; attempt++) {
    value = await read().catch(() => undefined);
    if (value) return value;
    await setTimeout(100);
  }
  fail(`${what}: ${JSON.stringify(value)}`);
}

/** The counts a text gives: problems on Web, and each surface's differences from Web (or "can't be built"). */
function counts(/** @type {string} */ text) {
  const found = {};
  for (const [, n, name] of text.matchAll(/(\d+) problems? on (Web)/g)) found[name] = Number(n);
  for (const [, name, n] of text.matchAll(/(Email|Terminal): (\d+)/g)) found[name] = Number(n);
  for (const [, name, n] of text.matchAll(/(Email|Terminal) shows (\d+) differences?/g)) found[name] = Number(n);
  for (const [, name] of text.matchAll(/(Email|Terminal) can’t be built/g)) found[name] = 'unbuilt';
  return found;
}

/** The focused element: what it is, whether it shows its ring, and whether that ring is inside the window. */
const FOCUSED = `(() => {
  const node = document.activeElement;
  const { left, right, top, bottom } = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
  const ring = outline ? parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth) : 0;
  return {
    label: node.getAttribute('aria-label'), name: node.getAttribute('name'), visible: node.matches(':focus-visible'),
    ring: outline || style.boxShadow !== 'none',
    inView: top - ring >= 0 && bottom + ring <= innerHeight && left - ring >= 0 && right + ring <= innerWidth,
  };
})()`;

test('a refused image address is a problem on Web, with Show to its Image URL field, until it is fixed',
  { timeout: 600000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    ok(port > 18000 || port < 8792, `port ${port}`);
    const server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    if (EVIDENCE) await mkdir(EVIDENCE, { recursive: true });
    const draftUrl = new URL('/api/draft', server.url);
    const start = await fetch(draftUrl).then((response) => response.json());
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send } = tab;
    const { press } = keyboard(tab);
    await send('Page.enable');
    const shot = async (/** @type {string} */ name, /** @type {string} */ at) => {
      if (!EVIDENCE) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(EVIDENCE, `${name}-${at}.png`), Buffer.from(data, 'base64'));
    };

    /** Presses Check page from the keyboard; returns the headline and the note under it once both have settled. */
    const checkPage = async () => {
      await until(() => evaluate(`!${q('#check')}.hasAttribute('disabled')`), 'Check page is ready');
      await evaluate(`${q(CHECK)}.focus()`);
      await press('Enter');
      await until(() => evaluate(`!['Not checked yet', 'Checking'].includes(${q('#proof-state')}.textContent)`),
        'the check ends');
      await until(() => evaluate(`!${q('[data-slot=agility-surface-parity]')}.hasAttribute('aria-busy')`),
        'the surface comparison ends');
      await setTimeout(500);
      const state = await evaluate(`${q('#proof-state')}.textContent`);
      const note = await evaluate(`${q('#proof-surfaces')}.innerText`);
      ok(await evaluate(SHOW_RESULT), 'Show result goes to it');
      // The note's Show reads "Show …" after its sentence; the counts are the sentences'.
      const lines = note.split('\n').map((line) => line.replace(/ Show .*$/, ''));
      const web = lines.filter((line) => REFUSED.test(line) || DEAD.test(line)).length;
      deepEqual(counts(state), { ...counts(note), ...(web && { Web: web }) }, `${state}\n${note}`);
      return { state, lines };
    };

    for (const [width, height] of [[1440, 900], [390, 844]]) {
      for (const theme of ['light', 'dark']) {
        const at = `${width}-${theme}`;
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const section = structuredClone(start.section);
        section.blocks.find((/** @type {any} */ { type }) => type === 'figure').src = 'javascript:alert(1)';
        const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
        equal(put.status, 200, await put.text());
        equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
        await until(() => evaluate(`document.readyState === 'complete' && ${q('bp-agility')}?.readOnly === false`),
          'the editor is ready');
        await evaluate('document.fonts.ready');

        const refused = await checkPage();
        match(refused.state, /^1 problem on Web · /, at);
        ok(!refused.state.includes('Clean on Web'), `${at}: ${refused.state}`);
        equal(refused.lines.filter((line) => REFUSED.test(line)).length, 1, at);
        await shot('refused-checked', at);

        await press('Tab');
        const show = await evaluate(FOCUSED);
        match(show.label ?? '', /^Show A triangle .* on the Web canvas$/, at);
        deepEqual({ ...show, label: undefined }, { label: undefined, name: null, visible: true, ring: true,
          inView: true }, `${at}: Tab reaches the note's Show, with its ring`);
        ok(await evaluate(`document.activeElement.closest('#proof-surfaces') !== null`), at);
        await shot('refused-show', at);

        await press('Enter');
        await until(() => evaluate(`document.activeElement === ${q(IMAGE_URL)}`), `${at}: Show lands on Image URL`);
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        deepEqual({ ...(await evaluate(FOCUSED)), label: undefined }, { label: undefined, name: 'src',
          visible: true, ring: true, inView: true }, `${at}: the Image URL field, with its ring`);
        equal(await evaluate(`${q(IMAGE_URL)}.value`), 'javascript:alert(1)', at);
        ok(await evaluate(`[...document.querySelectorAll('[data-slot=agility-difference-return]')]
          .some((row) => !row.hidden && row.innerText.includes('Back to Proof'))`), `${at}: Back to Proof`);
        deepEqual(await evaluate(CUT), [], `${at}: Back to Proof's row cuts no field or heading in half`);
        await shot('refused-image-url', at);

        // Fix the address from the keyboard; the next check is clean on Web again.
        await press('a', 4);
        await send('Input.insertText', { text: START_IMAGE });
        await press('Enter');
        await until(() => evaluate(`${q('#proof-state')}.textContent === 'Not checked yet'
          && ${q('[data-block-id=img] figure > img')}?.complete === true`), `${at}: the fixed address is saved`);
        // The fix left the Proof not checked and took its Show away: Back to Proof lands on the Proof, with its ring.
        await evaluate(`[...document.querySelectorAll(${JSON.stringify(BACK)})].find((b) => b.getClientRects().length)
          .focus()`);
        await press('Enter');
        await until(() => evaluate(`document.activeElement.id === 'proof-status'`), `${at}: Back lands on the Proof`);
        deepEqual(await evaluate(FOCUSED), { label: null, name: null, visible: true, ring: true, inView: true },
          `${at}: the Proof result, with its ring`);
        ok(await evaluate(ON_TOP), `${at}: nothing covers it`);
        await shot('refused-back', at);
        const fixed = await checkPage();
        match(fixed.state, /^Clean on Web\b/, at);
        ok(!fixed.state.includes('problem'), `${at}: ${fixed.state}`);
        equal(fixed.lines.filter((line) => REFUSED.test(line)).length, 0, at);
        equal(await evaluate(`${q(SHOW)}`), null, `${at}: no Show left in the note`);
        await shot('refused-fixed', at);
      }
    }
  });
