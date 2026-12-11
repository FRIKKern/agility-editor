// Images readers won't see though the web page accepts their address, in headless Chrome against the dev server at
// 1440×900 and 390×844, light and dark. Check page by keyboard on a 404 image (served by this test's own dev server),
// then on an http:// one: each time the headline says "1 problem on Web" and gives the counts the note gives, and the
// note's Show, reached by Tab with its ring, lands on the Image URL field, with its ring. The 404 image is a broken
// image with its alt text, as the note says. A working address and the next check are clean again. A refused address
// draws a placeholder on /live with the alt text, then the caption. No external network. Set
// AGILITY_UNSEEN_IMAGE_EVIDENCE to a folder to save each look there.
import { deepEqual, equal, fail, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { UNSHOWN } from '../src/canvas/figure.js';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { prove, startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

const EVIDENCE = process.env.AGILITY_UNSEEN_IMAGE_EVIDENCE;
const CHECK = '#check [data-slot=button]';
const SHOW = '#proof-surfaces ui-button [data-slot=button]';
const IMAGE_URL = '[data-slot=agility-block-inspector] [name=src]';
const SEEN = 'a broken image with its description\\.';
const FAILED = new RegExp(`^Image “[^”]+” didn’t load\\. Readers will see ${SEEN}`);
const HTTP = new RegExp(`^Image “[^”]+” has an http:// address, which secure pages block\\. Readers may see ${SEEN}`);
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;

async function until(read, what) {
  let value;
  for (let attempt = 0; attempt < 600; attempt++) {
    value = await read().catch(() => undefined);
    if (value) return value;
    await setTimeout(100);
  }
  fail(`${what}: ${JSON.stringify(value)}`);
}

/** The counts a text gives: problems on Web, and differences in Email and Terminal (or "can't be built"). */
function counts(/** @type {string} */ text) {
  const found = {};
  for (const [, n, name] of text.matchAll(/(\d+) problems? on (Web)/g)) found[name] = Number(n);
  for (const [, n, name] of text.matchAll(/(\d+) differences? in (Email|Terminal)/g)) found[name] = Number(n);
  for (const [, name, n] of text.matchAll(/(Email|Terminal) shows (\d+) differences?/g)) found[name] = Number(n);
  for (const [, name] of text.matchAll(/(Email|Terminal) can’t be built/g)) found[name] = 'unbuilt';
  return found;
}

/** The focused element: its label and name, whether it shows its ring, and whether that ring is inside the window. */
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

test('an image that doesn\'t load, or is on http://, is a problem on Web with Show to its Image URL, until it is '
  + 'fixed; a refused one is a placeholder on /live', { timeout: 600000, skip: !findChrome() }, async (t) => {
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
  const origin = new URL(server.url).origin;
  const draftUrl = new URL('/api/draft', server.url);
  const start = await fetch(draftUrl).then((response) => response.json());
  const ALT = start.section.blocks.find((/** @type {any} */ { type }) => type === 'figure').alt;
  ok(ALT?.trim(), 'the start figure has alt text');
  equal((await fetch(new URL('/media/missing-shape.png', origin))).status, 404, 'the 404 image is this server\'s');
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
  /** Saves the start page with its figure at `src`, then opens `path`. */
  const open = async (/** @type {string} */ src, path = '/') => {
    const section = structuredClone(start.section);
    section.blocks.find((/** @type {any} */ { type }) => type === 'figure').src = src;
    const put = await fetch(draftUrl, { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
    equal(put.status, 200, await put.text());
    equal((await send('Page.navigate', { url: new URL(path, origin).href })).errorText, undefined);
    await until(() => evaluate(`document.readyState === 'complete'`), `${path} loads`);
  };

  /** Presses Check page from the keyboard; returns the headline and the note's lines once both have settled. */
  const checkPage = async () => {
    await until(() => evaluate(`!${q('#check')}.hasAttribute('disabled')`), 'Check page is ready');
    await evaluate(`${q(CHECK)}.focus()`);
    await press('Enter');
    await until(() => evaluate(`!['Unchecked', 'Checking'].includes(${q('#proof-state')}.textContent)`),
      'the check ends');
    await until(() => evaluate(`!${q('[data-slot=agility-surface-parity]')}.hasAttribute('aria-busy')`),
      'the surface comparison ends');
    await setTimeout(500);
    const state = await evaluate(`${q('#proof-state')}.textContent`);
    const note = await evaluate(`${q('#proof-surfaces')}.innerText`);
    equal(await evaluate('document.activeElement.id'), 'proof-status', 'focus lands on the result');
    const lines = note.split('\n').map((line) => line.replace(/ Show .*$/, ''));
    const web = lines.filter((line) => FAILED.test(line) || HTTP.test(line)).length;
    deepEqual(counts(state), { ...counts(note), ...(web && { Web: web }) }, `${state}\n${note}`);
    equal(await evaluate(`${q('[data-surface=web]')}.textContent`), web ? `${web} problem on Web` : '',
      'the summary beside the surface switch agrees');
    return { state, lines };
  };

  /** Checks the page with one unseen image (`why`), follows its Show to Image URL, then types `next` there. */
  const unseen = async (/** @type {RegExp} */ why, /** @type {string} */ next, /** @type {string} */ at) => {
    const checked = await checkPage();
    match(checked.state, /^1 problem on Web · /, at);
    if (why === FAILED) {
      // What the note says readers see: the browser's broken image with its alt text.
      deepEqual(await evaluate(`(() => { const img = ${q('[data-block-id=img] figure > img')};
        return { failed: img.complete && img.naturalWidth === 0, alt: img.alt }; })()`),
      { failed: true, alt: ALT }, at);
    }
    equal(checked.lines.filter((line) => why.test(line)).length, 1, `${at}: ${checked.lines.join(' | ')}`);
    await shot(`${why === FAILED ? 'failed' : 'http'}-checked`, at);
    await press('Tab');
    const show = await evaluate(FOCUSED);
    match(show.label ?? '', /^Show A triangle .* on the Web canvas$/, at);
    deepEqual({ ...show, label: undefined }, { label: undefined, name: null, visible: true, ring: true,
      inView: true }, `${at}: Tab reaches the note's Show, with its ring`);
    await shot(`${why === FAILED ? 'failed' : 'http'}-show`, at);
    await press('Enter');
    await until(() => evaluate(`document.activeElement === ${q(IMAGE_URL)}`), `${at}: Show lands on Image URL`);
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    deepEqual({ ...(await evaluate(FOCUSED)), label: undefined }, { label: undefined, name: 'src',
      visible: true, ring: true, inView: true }, `${at}: the Image URL field, with its ring`);
    await shot(`${why === FAILED ? 'failed' : 'http'}-image-url`, at);
    await press('a', 4);
    await send('Input.insertText', { text: next });
    await press('Enter');
    await until(() => evaluate(`${q('#proof-state')}.textContent === 'Unchecked'
      && ${q('[data-block-id=img] figure > img')}?.getAttribute('src') === ${JSON.stringify(next)}
      && ${q('[data-block-id=img] figure > img')}.complete`), `${at}: the new address is saved`);
  };

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const theme of ['light', 'dark']) {
      const at = `${width}-${theme}`;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });

      // A refused address on /live: the frame says the picture can't be shown, then its alt text on a line of its own,
      // in the image slot above the caption.
      await open('javascript:alert(1)', '/live');
      const live = await evaluate(`(() => {
        const frame = document.querySelector('figure > [role=img]');
        const { width, height } = frame?.getBoundingClientRect() ?? {};
        return { label: frame?.getAttribute('aria-label'), lines: frame?.innerText.split('\\n'), width, height,
          next: frame?.nextElementSibling?.localName ?? null, img: document.querySelectorAll('figure img').length };
      })()`);
      deepEqual({ ...live, width: live.width > 100, height: live.height > 10 }, { label: `${UNSHOWN} ${ALT}`,
        lines: [UNSHOWN, ALT], width: true, height: true, next: 'figcaption', img: 0 },
        `${at}: ${JSON.stringify(live)}`);
      await shot('refused-live', at);

      // One that doesn't load on /live: the same words over the image's own box, not the broken icon.
      await open('/media/missing-shape.png', '/live');
      const failed = await evaluate(`(() => {
        const img = document.querySelector('figure > img'), after = getComputedStyle(img, '::after');
        return { failed: img.complete && img.naturalWidth === 0, words: after.content, over: after.position };
      })()`);
      ok(failed.words.startsWith(`"${UNSHOWN}"`) && failed.words.includes('attr(alt)'), `${at}: ${failed.words}`);
      deepEqual({ ...failed, words: undefined }, { failed: true, words: undefined, over: 'absolute' }, at);
      await shot('failed-live', at);

      await open('/media/missing-shape.png');
      await until(() => evaluate(`${q('bp-agility')}?.readOnly === false`), 'the editor is ready');
      await evaluate('document.fonts.ready');
      await unseen(FAILED, `http://127.0.0.1:${new URL(origin).port}${START_IMAGE}`, at);
      await unseen(HTTP, START_IMAGE, at);

      const fixed = await checkPage();
      match(fixed.state, /^Clean on Web\b/, at);
      ok(!fixed.state.includes('problem'), `${at}: ${fixed.state}`);
      equal(fixed.lines.filter((line) => FAILED.test(line) || HTTP.test(line)).length, 0, at);
      equal(await evaluate(`${q(SHOW)}`), null, `${at}: no Show left in the note`);
      await shot('unseen-fixed', at);
    }
  }
});
