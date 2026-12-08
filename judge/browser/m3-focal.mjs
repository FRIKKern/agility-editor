import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { chromeUp, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { resolvePlaces } from '../../src/canvas/grid.js';
import { createM1Page } from '../../src/model/m1-page.js';
import { judge } from '../judge.mjs';
import { openPage } from './cdp.mjs';
import { FRAMES, rgbHex } from './measure.mjs';

/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {readonly [number, number]} Focal */
/** @typedef {'wide' | 'compact'} Frame */

const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms));

const HTML = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/src/chrome/layout.css">
<style>
  body { margin: 0; }
  bp-agility {
    --ui-background: white;
    --ui-foreground: #1a1a1a;
    --ui-border: #1a1a1a;
    --ui-font-sans: sans-serif;
  }
  #canvas figure {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    height: 100%;
    margin: 0;
  }
  bp-agility #canvas img { width: 100%; height: 100%; object-fit: cover; }
</style>
<bp-agility data-readonly><section id="canvas" data-slot="agility-canvas"></section></bp-agility>`;

function fixtureServer() {
  return createServer((req, res) => {
    const path = req.url ?? '';
    if (path === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(HTML);
      return;
    }
    if (/^\/src\/(?:[\w-]+\/)*[\w-]+\.(?:js|css)$/.test(path)) {
      try {
        const contents = readFileSync(new URL(`../..${path}`, import.meta.url));
        res.setHeader('content-type', path.endsWith('.css') ? 'text/css' : 'text/javascript');
        res.end(contents);
      } catch (error) {
        res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
      }
      return;
    }
    res.writeHead(404).end();
  });
}

/** @param {Section} section @param {Frame} frame @param {Window} browser */
async function inChrome(section, frame, browser) {
  const { document, scrollX, scrollY } = browser;
  /** @param {Element} el */
  function rect(el) {
    const { left, top, width, height } = el.getBoundingClientRect();
    return { x: left + scrollX, y: top + scrollY, w: width, h: height };
  }

  /** @param {HTMLImageElement} img */
  function measureImage(img) {
    const image = rect(img);
    const { naturalWidth: w, naturalHeight: h } = img;
    const { objectFit, objectPosition } = browser.getComputedStyle(img);
    const match = /^([\d.]+)% ([\d.]+)%$/.exec(objectPosition);
    if (objectFit !== 'cover' || !match || Math.min(image.w, image.h, w, h) <= 0) {
      throw new Error(`cannot measure image crop: ${objectFit} ${objectPosition}`);
    }
    const scale = Math.max(image.w / w, image.h / h);
    // CSS aligns each percentage in the content box with the same percentage on the scaled image.
    /** @param {number} size @param {number} natural @param {number} pct */
    function axis(size, natural, pct) {
      const scaled = natural * scale;
      const start = Math.max(0, (scaled - size) * pct / 100) / scaled;
      return [start, Math.min(size / scaled, 1 - start)];
    }
    const [x, width] = axis(image.w, w, Number(match[1]));
    const [y, height] = axis(image.h, h, Number(match[2]));
    return {
      crop: { x, y, w: width, h: height },
      media: { image, natural: { w, h }, objectFit, objectPosition,
        cropPx: { x: x * w, y: y * h, w: width * w, h: height * h } },
    };
  }

  const moduleUrl = new URL('/src/canvas/grid.js', browser.location.href).href;
  const { renderCanvas } = await import(moduleUrl);
  const canvas = document.querySelector('#canvas');
  renderCanvas(canvas, section, frame, { selected: [], lifted: null });
  if (canvas.getAttribute('data-frame') !== frame) throw new Error(`canvas did not render ${frame}`);
  await document.fonts.ready;
  await Promise.all([...canvas.querySelectorAll('img')].map((img) => img.decode()));
  const rows = [...canvas.querySelectorAll('[data-block-id]')].map((el) => {
    const id = el.getAttribute('data-block-id');
    const content = el.firstElementChild;
    const box = { block: id, ...rect(el) };
    const block = { id, section: section.id };
    const img = content.querySelector('img');
    if (img) return { block: { ...block, kind: 'image', alt: img.alt }, box: { ...box, ...measureImage(img) } };
    const level = /^H[1-6]$/.test(content.tagName) ? Number(content.tagName[1]) : null;
    const text = content.textContent.trim();
    const { color, fontSize, fontWeight } = browser.getComputedStyle(content);
    const pt = parseFloat(fontSize) * 0.75;
    return {
      block: { ...block, text, ...(level ? { kind: 'heading', level } : { kind: 'text' }) },
      box: { ...box, content_w: box.w + Math.max(0, el.scrollWidth - el.clientWidth),
        content_h: box.h + Math.max(0, el.scrollHeight - el.clientHeight) },
      colour: { fg: color, bg: browser.getComputedStyle(el).backgroundColor, where: id,
        large: pt >= 18 || (pt >= 14 && Number(fontWeight) >= 700) },
    };
  });
  return { rows, sectionBox: rect(canvas), scroll_w: document.documentElement.scrollWidth };
}

/** @param {Section} section @param {string} url @param {number} port @param {number} timeoutMs */
async function capture(section, url, port, timeoutMs) {
  const page = await openPage(port, { timeoutMs });
  try {
    const nav = await page.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(`focal fixture did not open: ${nav.errorText}`);
    const ready = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`;
    const end = Date.now() + timeoutMs;
    while (!(await page.evaluate(ready).catch(() => false))) {
      if (Date.now() >= end) throw new Error('focal fixture did not load');
      await pause(50);
    }
    const frames = { compact: {}, wide: {} };
    const colours = new Map();
    let rows = [];
    for (const { w, h } of FRAMES) {
      /** @type {Frame} */ const frame = w < 768 ? 'compact' : 'wide';
      await page.send('Emulation.setDeviceMetricsOverride',
        { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      const args = `${JSON.stringify(section)}, ${JSON.stringify(frame)}, window`;
      /** @type {Awaited<ReturnType<typeof inChrome>>} */
      const m = await page.evaluate(`(${inChrome})(${args})`);
      if (!rows.length) rows = m.rows;
      frames[frame][w] = { viewport: { w, h }, scroll_w: m.scroll_w,
        sections: { [section.id]: m.sectionBox }, boxes: m.rows.map(({ box }) => box) };
      for (const { colour } of m.rows) {
        if (!colour) continue;
        const pair = { ...colour, fg: rgbHex(colour.fg), bg: rgbHex(colour.bg) };
        colours.set(JSON.stringify(pair), pair);
      }
    }
    return { frames, rows, colors: [...colours.values()] };
  } finally {
    await page.close();
  }
}

/**
 * Measure the cover fixture on an existing headless Chrome's CDP port.
 * @param {{ port: number, section?: Section, focalOverride?: Focal, timeoutMs?: number }} options
 */
export async function measureFocalCrops({ port, section = createM1Page(), focalOverride, timeoutMs = 45000 }) {
  const model = structuredClone(section);
  const images = model.blocks.filter(({ type }) => type === 'image' || type === 'figure');
  const frameNames = /** @type {const} */ (['compact', 'wide']);
  const focals = Object.fromEntries(frameNames.map((frame) => {
    const places = resolvePlaces(model, frame);
    if (focalOverride) model.layout.frames[frame].places = places;
    const points = {};
    for (const { id } of images) {
      if (focalOverride && places[id]) places[id].focal = [...focalOverride];
      const focal = places[id]?.focal;
      if (focal) points[id] = { x: focal[0], y: focal[1] };
    }
    if (!Object.keys(points).length) throw new Error(`no focal image in ${frame}`);
    return [frame, points];
  }));
  const server = fixtureServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  try {
    const { port: httpPort } = /** @type {import('node:net').AddressInfo} */ (server.address());
    const url = `http://127.0.0.1:${httpPort}/`;
    const { frames, rows, colors } = await capture(model, url, port, timeoutMs);
    const canvas = await capture(model, url, port, timeoutMs);
    const measured = new Map(rows.map(({ block }) => [block.id, block]));
    const blocksFor = (/** @type {Frame} */ frame) => model.blocks.map(({ id }) => {
      const block = measured.get(id);
      if (!block) throw new Error(`missing rendered block ${id}`);
      const focal = focals[frame][id];
      return focal ? { ...block, focal } : block;
    });
    const snapshot = {
      doc_id: model.id, rev: 1, measured_at: new Date().toISOString(), frames, canvas_frames: canvas.frames,
      blocks: blocksFor('wide'), reading_order: rows.map(({ block }) => block.id), colors,
    };
    // The complete snapshot uses the reference focal. Each frame also gets its own focal law check.
    const focalLaws = Object.fromEntries(frameNames.map((frame) => {
      const grade = judge({ ...snapshot, blocks: blocksFor(frame), frames: { [frame]: frames[frame] },
        canvas_frames: { [frame]: canvas.frames[frame] } });
      return [frame, grade.laws.find(({ id }) => id === 'focal-outside-crop')];
    }));
    return { snapshot, proof: judge(snapshot), focals, focalLaws };
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve(undefined)));
  }
}

/** @param {number} pid @param {NodeJS.Signals | 0} signal */
function signalChrome(pid, signal) {
  try { process.kill(pid, signal); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
}

/**
 * Own a dedicated Chrome process and its profile for the duration of a run.
 * @template T
 * @param {number} port
 * @param {(pid: number) => Promise<T>} run
 */
export async function withFocalChrome(port, run) {
  if (await chromeUp(port)) throw new Error(`CDP port ${port} already has a Chrome`);
  const dir = profileDir(port);
  mkdirSync(dir);
  let pid;
  try {
    pid = await startChrome(port);
    if (!pid) throw new Error(`no owned Chrome on ${port}`);
    return await run(pid);
  } finally {
    try {
      if (pid) {
        for (const signal of /** @type {const} */ (['SIGTERM', 'SIGKILL'])) {
          if (!signalChrome(-pid, signal)) signalChrome(pid, signal);
          const end = Date.now() + 5000;
          while (signalChrome(pid, 0) && Date.now() < end) await pause(50);
          if (!signalChrome(pid, 0)) break;
        }
        if (signalChrome(pid, 0)) throw new Error(`Chrome on ${port} did not exit`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = 27500 + (process.pid % 1000);
  await withFocalChrome(port, async () => {
    const results = [];
    for (const [name, focalOverride] of /** @type {const} */ ([['default'], ['corner', [0.9, 0.1]]])) {
      const result = await measureFocalCrops({ port, focalOverride });
      results.push({ name, ...result });
      if (result.proof.status !== 'pass' || Object.values(result.focalLaws).some((law) => law.status !== 'pass')) {
        process.exitCode = 1;
      }
    }
    console.log(JSON.stringify(results, null, 2));
  });
}
