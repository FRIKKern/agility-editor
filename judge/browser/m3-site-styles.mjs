// M3 "Site styles refuse failing pairs" in real Chrome: the dev server's own editor page (index.html, standalone.js)
// on the dev server's draft, its Check page running the dev server's own proof (prove in scripts/dev.mjs), and the
// judge grading the declared pairs on the /live page that Chrome measured, forwarded by the editor's withSiteStyles.
// One owned Chrome serves both the editor tab and every measurement; it and its profile are gone afterwards.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { prove, startDevServer } from '../../scripts/dev.mjs';
import { loadBarkuiAssets, PARTS, stylesheets, withAssetBase } from '../../scripts/lib/barkui-serve.mjs';
import { chromeUp, freePort, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { liveProofInput } from '../../scripts/lib/dev-live-page.mjs';
import {
  FRAMES, largeTextFindings, measureCanvases, measureLarge, measureLive, withLargeText,
} from '../../scripts/lib/proof-canvas.mjs';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { withSiteStyles } from '../../src/model/site-styles.js';
import { judge } from '../judge.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
const CHECK = '#check [data-slot=button]';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const BAR_PUBLISH = `[data-slot=agility-publish] ${PUBLISH}`;
const EDIT = 'ui-toolbar[role=toolbar][aria-label="Edit"]';
const LINKS = stylesheets(loadBarkuiAssets(new URL('../..', import.meta.url).pathname, PARTS).baseCss);
const STEP = (name) => `${EDIT} ui-button[aria-label="${name}"] [data-slot=button]`;

/** Read until `matches`, or throw with the last value after `ms`. */
async function until(read, matches, what, ms = 60000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read().catch((error) => ({ error: String(error?.message ?? error) }));
    if (matches(value)) return value;
    if (Date.now() >= end) throw new Error(`${what}: still ${JSON.stringify(value)}`);
    await pause(50);
  }
}

/**
 * Own a Chrome and a dev server for `run`, and stop both however it ends. A Chrome already on the port is refused,
 * and none found fails: startChrome() throws "no Chrome found", so this proof never passes without measuring.
 * @param {(editor: Editor) => Promise<void>} run @returns {Promise<{ pid: number, port: number }>}
 */
export async function withSiteStylesEditor(run) {
  const port = await freePort();
  if (await chromeUp(port)) throw new Error(`CDP port ${port} already has a Chrome`);
  let pid, server, tab, dir;
  try {
    pid = await startChrome(port);
    if (!pid) throw new Error(`no owned Chrome on ${port}`);
    server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port));
    tab = await openTab(port);
    dir = await mkdtemp(join(tmpdir(), 'agility-site-styles-'));
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1,
      mobile: false });
    await run(editor(port, server.url, tab, dir));
  } finally {
    try {
      try { await tab?.close(); } finally { await server?.close(); }
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
    }
  }
  return { pid, port };
}

/** @typedef {ReturnType<typeof editor>} Editor */

/** @param {number} port @param {string} url @param {Awaited<ReturnType<typeof openTab>>} tab @param {string} dir */
function editor(port, url, tab, dir) {
  const { evaluate } = tab;
  /** A real mouse click on `selector`, brought into view first: a check moves focus, and the page with it. */
  const click = async (/** @type {string} */ selector) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
    await tab.click(selector);
  };
  const api = (path, init) => fetch(new URL(path, url), init).then(async (response) => {
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
    return response.json();
  });
  /** The dev server's stored draft: { section, fields, rev, … }. */
  const draft = () => api('/api/draft');

  /** Store `siteStyles` in the draft as if from elsewhere (undefined declares none), never checked by the editor. */
  async function store(siteStyles) {
    const body = await draft();
    if (siteStyles === undefined) delete body.section.siteStyles;
    else body.section.siteStyles = siteStyles;
    return api('/api/draft', { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body) });
  }

  /** The editor's state, as the page shows it. */
  const read = () => evaluate(`(() => {
    const el = ${EDITOR};
    const slot = (selector) => [...document.querySelectorAll(selector)].filter((node) => node.checkVisibility());
    const publish = slot(${JSON.stringify(PUBLISH)}).map((node) => ({ disabled: node.hasAttribute('data-disabled'),
      title: node.title }));
    return { ready: !!el && el.readOnly === false && !document.querySelector('#check').hasAttribute('disabled'),
      rev: el?.rev ?? null, proof: el?.proofBundle ? String(el.proofBundle.rev) : null,
      section: el?.section ?? null, publish,
      state: document.querySelector('#proof-state')?.textContent ?? '',
      next: document.querySelector('#proof-next')?.textContent ?? '',
      said: document.querySelector('#draft-error')?.textContent ?? '' };
  })()`);

  /** Wait until the editor holds the stored draft, saved and unlocked. */
  async function settled() {
    /** @type {any} */ let stored;
    await until(async () => {
      stored = await draft();
      return read();
    }, (now) => now?.ready === true && now.rev === stored.rev, 'the editor holds the saved draft');
    return { stored, shown: await read() };
  }

  return {
    port, tab, draft, store, read, settled,
    /** Open the editor page fresh on the stored draft. */
    async open() {
      const nav = await tab.send('Page.navigate', { url });
      if (nav.errorText) throw new Error(`the editor did not open: ${nav.errorText}`);
      await until(() => evaluate(`document.readyState === 'complete' && location.href === ${JSON.stringify(url)}`),
        Boolean, 'the editor page loads');
      return settled();
    },
    /** set-site-styles through the editor's own apply, as an edit; the editor's error events are returned. */
    async set(siteStyles) {
      const result = await evaluate(`(() => {
        const el = ${EDITOR}, errors = [];
        const listen = (event) => errors.push(event.detail);
        el.addEventListener('bp-agility:error', listen);
        try {
          const ok = el.apply({ op: 'set-site-styles', section: el.section.id, siteStyles: ${JSON.stringify(
    siteStyles)} }, 'Set site styles');
          return { ok, errors: JSON.parse(JSON.stringify(errors)) };
        } finally { el.removeEventListener('bp-agility:error', listen); }
      })()`);
      return { ...result, ...(await settled()) };
    },
    /** Press the Edit toolbar's Undo or Redo, and wait for the save. */
    async step(/** @type {'Undo' | 'Redo'} */ name) {
      const before = (await draft()).rev;
      await click(STEP(name));
      await until(draft, (now) => now?.rev !== undefined && now.rev !== before, `${name} is saved`);
      return settled();
    },
    /** Press Check page and wait for its result on the version the editor shows. */
    async check() {
      await click(CHECK);
      return until(read, (now) => /^(Clean|Blocked|Couldn)/.test(now?.state ?? '') && now.proof === now.rev,
        'Check page', 120000);
    },
    /** The laws of the bundle Check page gave the editor. */
    proofLaws: () => evaluate(`JSON.parse(JSON.stringify(${EDITOR}.proofBundle.laws))`),
    /** Press the bar's Publish request and return what the page says next. */
    async publish() {
      await click(BAR_PUBLISH);
      return until(read, (now) => /ready to publish/.test(now?.next ?? ''), 'Publish request is taken');
    },
    /** Press a shut Publish request, give the page a moment, and return what it shows. */
    async pressShut() {
      await click(BAR_PUBLISH);
      await pause(500);
      return read();
    },
    /** Chrome measures the dev server's /live page at the judge's five widths, and the judge grades it: as is, and
     * with the stored section's site styles forwarded by withSiteStyles. */
    async judged() {
      const stored = await draft();
      const live = await fetch(new URL('/live', url));
      if (!live.ok || live.headers.get('etag') !== `"${stored.rev}"`) throw new Error('/live is not the stored draft');
      const file = join(dir, `live-${stored.rev}.html`);
      await writeFile(file, withAssetBase(await live.text(), new URL(url).origin));
      // The measurements Check page takes (prove in scripts/dev.mjs): /live at five widths, the editor's canvases
      // against it, and the 200 % text pass. Only the forwarding of the declared site styles is added.
      const snapshot = await measureLive(file, port, FRAMES);
      const { section, fields } = stored;
      const { canvasFrames, dropped } = await measureCanvases(new URL(url).origin, port, { section, fields },
        { frames: FRAMES, liveBlocks: snapshot.blocks, dir, links: LINKS });
      if (dropped.length) throw new Error(`the canvases were not all measured: ${JSON.stringify(dropped)}`);
      const large = largeTextFindings(await measureLarge(file, port), section);
      const { input } = liveProofInput({ ...snapshot, rev: stored.rev, canvas_frames: canvasFrames }, section);
      const forwarded = withSiteStyles(input, section);
      const graded = withLargeText(judge(forwarded), large);
      return { stored, input, forwarded, plain: withLargeText(judge(input), large), graded };
    },
  };
}
