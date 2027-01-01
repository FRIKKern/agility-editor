// M3 "Derived frames ship at the default the M0 number chose" in real Chrome: the dev server's own editor page
// (index.html, standalone.js) on the dev server's draft, its /live page, Check page running the dev server's own proof
// (prove in scripts/dev.mjs), and the judge on what Chrome measured. A planted fault is served to Chrome in place of
// one editor module, so the editor page and the canvases the judge measures run it; nothing under src/ changes.
// One owned Chrome serves every tab and measurement; it and its profile are gone afterwards.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { prove, startDevServer } from '../../scripts/dev.mjs';
import { loadBarkuiAssets, PARTS, resolveAsset, stylesheets, withAssetBase } from '../../scripts/lib/barkui-serve.mjs';
import { chromeUp, freePort, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { liveProofInput } from '../../scripts/lib/dev-live-page.mjs';
import {
  FRAMES, largeTextFindings, measureCanvases, measureLarge, measureLive, withLargeText,
} from '../../scripts/lib/proof-canvas.mjs';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { judge } from '../judge.mjs';
import { CANVAS, EDITOR, READ_CANVAS, READ_LIVE } from './m3-derived-default-cases.mjs';

const EDIT = 'ui-toolbar[role=toolbar][aria-label="Edit"]';
const STEP = (name) => `${EDIT} ui-button[aria-label="${name}"] [data-slot=button]`;
/** The button of View, the menu in the editor's bar that holds the preview widths. Without it they lie in the bar. */
const VIEW = '[data-slot=agility-view] > ui-popover-trigger > button';
const LINKS = stylesheets(loadBarkuiAssets(new URL('../..', import.meta.url).pathname, PARTS).baseCss);
/** CDP modifier bits. */
const ALT = 1, SHIFT = 8;

/** Chrome draws a tab behind another once a second, and each key and press there waits for that.
 * @param {Awaited<ReturnType<typeof openTab>>} tab */
const toFront = (tab) => tab.send('Page.bringToFront');

/** Read until `matches`, or throw with the last value after `ms`. */
async function until(read, matches, what, ms = 30000) {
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
export async function withDerivedEditor(run) {
  const port = await freePort();
  if (await chromeUp(port)) throw new Error(`CDP port ${port} already has a Chrome`);
  /** @type {{ path: string, plant: (text: string) => string } | null} */ let planted = null;
  const readAsset = (assets, pathname) => {
    const asset = resolveAsset(assets, pathname);
    return asset && planted?.path === pathname ? { ...asset, body: planted.plant(String(asset.body)) } : asset;
  };
  let pid, server, tab, reader, dir;
  try {
    pid = await startChrome(port);
    if (!pid) throw new Error(`no owned Chrome on ${port}`);
    server = await startDevServer(0, (origin, draft) => prove(origin, draft, undefined, port), readAsset);
    tab = await openTab(port);
    reader = await openTab(port);
    await reader.send('Page.setBypassCSP', { enabled: true });
    dir = await mkdtemp(join(tmpdir(), 'agility-derived-'));
    await run(editor(port, server.url, tab, reader, dir, (next) => { planted = next; }));
  } finally {
    try {
      try { await tab?.close(); } finally { try { await reader?.close(); } finally { await server?.close(); } }
    } finally {
      try { await stopOwnedChrome(port, pid); } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
    }
  }
  return { pid, port };
}

/** @typedef {ReturnType<typeof editor>} Editor */

/**
 * @param {number} port @param {string} url @param {Awaited<ReturnType<typeof openTab>>} tab
 * @param {Awaited<ReturnType<typeof openTab>>} reader a second tab, for the /live page @param {string} dir
 * @param {(plant: { path: string, plant: (text: string) => string } | null) => void} setPlant
 */
function editor(port, url, tab, reader, dir, setPlant) {
  const { evaluate } = tab;
  const api = (path, init) => fetch(new URL(path, url), init).then(async (response) => {
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
    return response.json();
  });
  /** The dev server's stored draft: { section, fields, rev, … }. */
  const draft = () => api('/api/draft');
  const width = (/** @type {Awaited<ReturnType<typeof openTab>>} */ on, /** @type {number} */ w) =>
    on.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
  const state = () => evaluate(`({ ready: ${EDITOR}?.readOnly === false, rev: ${EDITOR}?.rev ?? null,
    section: ${EDITOR}?.section ?? null })`);
  /** Wait until the editor holds the stored draft, saved and unlocked. */
  async function settled() {
    /** @type {any} */ let stored;
    await until(async () => {
      stored = await draft();
      return state();
    }, (now) => now?.ready === true && now.rev === stored.rev, 'the editor holds the saved draft');
    return { stored, shown: await state() };
  }
  /** Do `act`, wait for its save, and return the stored draft. */
  async function saved(/** @type {() => Promise<unknown>} */ act, /** @type {string} */ what) {
    const before = (await draft()).rev;
    await act();
    await until(draft, (now) => now?.rev !== undefined && now.rev !== before, `${what} is saved`);
    return settled();
  }
  const press = async (/** @type {string} */ selector) => {
    await toFront(tab);
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`);
    await tab.click(selector);
  };

  return {
    port, draft, settled,
    /** Serve `plant` in place of one editor module from now on (null serves src/ as it is). */
    plant: setPlant,
    /** Store `section` in the draft as if from elsewhere. */
    async store(/** @type {any} */ section) {
      const body = await draft();
      body.section = section;
      return api('/api/draft', { method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body) });
    },
    /** Open the editor page fresh on the stored draft, `w` pixels wide. */
    async open(/** @type {number} */ w) {
      await width(tab, w);
      const nav = await tab.send('Page.navigate', { url });
      if (nav.errorText) throw new Error(`the editor did not open: ${nav.errorText}`);
      await until(() => evaluate(`document.readyState === 'complete' && !!${CANVAS}?.dataset.frame`), Boolean,
        'the editor page loads');
      return settled();
    },
    /** Press the preview width `w`, in the bar or in View, as an author picks a screen size, and give the editor up
     * to 5 s to draw `frame`. Whatever it draws then is what the proof asserts on, so an editor that never draws it
     * fails there. */
    async pick(/** @type {number} */ w, /** @type {string} */ frame) {
      const view = await evaluate(`!!document.querySelector(${JSON.stringify(VIEW)})`);
      const open = (/** @type {boolean} */ now) => until(() => evaluate(
        `document.querySelector(${JSON.stringify(VIEW)}).getAttribute('aria-expanded')`),
      (is) => is === String(now), `View is ${now ? 'open' : 'shut'}`);
      if (view) {
        await press(VIEW);
        await open(true);
      }
      await press(`[data-slot=agility-viewport-bar] ui-segmented-control [value="${w}"]`);
      if (view) {
        await press(VIEW);
        await open(false);
      }
      await until(() => evaluate(`${CANVAS}.dataset.frame`), (now) => now === frame, frame, 5000).catch(() => {});
    },
    /** What the editor canvas draws now. */
    canvas: () => evaluate(READ_CANVAS),
    /** The /live page as Chrome draws it at each width in `widths`. */
    async live(/** @type {number[]} */ widths) {
      await toFront(reader);
      const nav = await reader.send('Page.navigate', { url: new URL('/live', url).href });
      if (nav.errorText) throw new Error(`/live did not open: ${nav.errorText}`);
      await until(() => reader.evaluate(`document.readyState === 'complete' && !!document.querySelector('.canvas')`),
        Boolean, '/live loads');
      const drawn = {};
      for (const w of widths) {
        await width(reader, w);
        await reader.evaluate('document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(done)))');
        drawn[w] = await reader.evaluate(READ_LIVE);
      }
      return drawn;
    },
    /** Alt+Shift+ArrowLeft on block `id`: the keyboard resize, one column narrower. */
    resizeKey: (/** @type {string} */ id) => saved(async () => {
      await toFront(tab);
      await evaluate(`${EDITOR}.focusBlock(${JSON.stringify(id)})`);
      await tab.key('ArrowLeft', 'ArrowLeft', ALT | SHIFT);
    }, 'the keyboard resize'),
    /** Press the editor's Pin frame or Reset to derived layout (src/chrome/place-inspector.js) beside the canvas. */
    placeButton: (/** @type {'pin' | 'reset'} */ which) => saved(async () => {
      await evaluate(`(async () => {
        const el = ${EDITOR};
        if (!window.__place) {
          const { createPlaceInspector } = await import('/src/chrome/place-inspector.js');
          const inspector = createPlaceInspector(document, { onOp: (op) => el.apply(op, 'Layout') });
          document.body.prepend(inspector.panel);
          window.__place = () => inspector.sync({ section: el.section, frame: el.frame, block: null });
        }
        window.__place();
      })()`);
      await press(`[data-slot=agility-place-${which}] [data-slot=button]`);
    }, `the ${which} press`),
    /** Press the Edit toolbar's Undo or Redo. */
    step: (/** @type {'Undo' | 'Redo'} */ name) => saved(() => press(STEP(name)), name),
    /** Press Check page and wait for its result on the version the editor shows. */
    async check() {
      await press('#check [data-slot=button]');
      return until(() => evaluate(`({ state: document.querySelector('#proof-state')?.textContent ?? '',
        proof: ${EDITOR}.proofBundle ? String(${EDITOR}.proofBundle.rev) : null, rev: ${EDITOR}.rev,
        laws: ${EDITOR}.proofBundle ? JSON.parse(JSON.stringify(${EDITOR}.proofBundle.laws)) : null })`),
      (now) => /^(Clean|Blocked|Couldn)/.test(now?.state ?? '') && now.proof === now.rev, 'Check page', 120000);
    },
    /** Chrome measures /live and the editor's canvases as Check page does, at the judge's five widths, and the judge
     * grades them: the input, and the bundle with the 200 % text pass. */
    async judged() {
      const stored = await draft();
      const live = await fetch(new URL('/live', url));
      if (!live.ok || live.headers.get('etag') !== `"${stored.rev}"`) throw new Error('/live is not the stored draft');
      const file = join(dir, `live-${stored.rev}.html`);
      await writeFile(file, withAssetBase(await live.text(), new URL(url).origin));
      const snapshot = await measureLive(file, port, FRAMES);
      const { section, fields } = stored;
      const { canvasFrames, dropped } = await measureCanvases(new URL(url).origin, port, { section, fields },
        { frames: FRAMES, liveBlocks: snapshot.blocks, dir, links: LINKS });
      if (dropped.length) throw new Error(`the canvases were not all measured: ${JSON.stringify(dropped)}`);
      const large = largeTextFindings(await measureLarge(file, port), section);
      const { input } = liveProofInput({ ...snapshot, rev: stored.rev, canvas_frames: canvasFrames }, section);
      return { stored, input, graded: withLargeText(judge(input), large) };
    },
  };
}
