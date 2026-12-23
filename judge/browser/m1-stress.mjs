import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { chromeUp, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { resolvePlaces, tokenVar } from '../../src/canvas/grid.js';
import { createM1Page } from '../../src/model/m1-page.js';
import { judge } from '../judge.mjs';
import { openPage } from './cdp.mjs';
import { FRAMES, rgbHex } from './measure.mjs';
import { pastBelow } from './past-box.mjs';

/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {import('../../src/model/types.js').Block} Block */
/** @typedef {{ name: string, html: string, zoom?: number }} StressPage */

// STRESS-1's five cases. zoom-200 is browser zoom: the same page, measured with the zoom below.
const VARIANTS = ['text+40%', 'heading-3x', 'rtl', 'zoom-200', 'missing-image'];
const ZOOM = /** @type {Record<string, number>} */ ({ 'zoom-200': 2 });
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"]/g, (char) => entities[char]);

/** @param {unknown} value */
function growText(value) {
  const text = String(value ?? '');
  const chars = Array.from(text);
  return chars.length ? `${text} ${chars.slice(0, Math.ceil(chars.length * 0.4) - 1).join('')}` : text;
}

/** @param {Block} block @param {string} variant */
function stressBlock(block, variant) {
  if (variant === 'text+40%') {
    if (block.type === 'paragraph') return { ...block, text: growText(block.text) };
    if (block.type === 'figure') return { ...block, caption: growText(block.caption) };
    if (block.type === 'action') return { ...block, label: growText(block.label) };
  }
  if (variant === 'heading-3x' && block.type === 'heading') {
    return { ...block, heading: Array(3).fill(block.heading).join(' ') };
  }
  if (variant === 'missing-image' && block.type === 'figure') return { ...block, src: '/missing-image.png' };
  return block;
}

/** @param {Block} block */
function blockMarkup(block) {
  const mark = `data-block="${escapeHtml(block.id)}"`;
  switch (block.type) {
    case 'heading': {
      const level = /^[1-6]$/.test(String(block.level)) ? Number(block.level) : 1;
      return `<h${level} ${mark}>${escapeHtml(block.heading)}</h${level}>`;
    }
    case 'figure':
      return `<figure><img ${mark} src="${escapeHtml(block.src)}" alt="${escapeHtml(block.alt)}">
        <figcaption data-block="${escapeHtml(block.id)}-caption">${escapeHtml(block.caption)}</figcaption></figure>`;
    case 'action':
      return `<a ${mark} href="${escapeHtml(block.href)}">${escapeHtml(block.label)}</a>`;
    default:
      return `<p ${mark}>${escapeHtml(block.text)}</p>`;
  }
}

/** @param {Section} section @param {string} [variant] */
export function renderM1StressPage(section, variant) {
  const compact = resolvePlaces(section, 'compact');
  const wide = resolvePlaces(section, 'wide');
  const { row, gap } = section.layout.grid;
  const tokens = `--agility-row: ${tokenVar(row, 'row-m')}; --agility-gap: ${tokenVar(gap, 'gap-m')}`;
  const blocks = section.blocks.map((block) => {
    const c = compact[block.id]?.area.join(' / ') ?? 'auto';
    const w = wide[block.id]?.area.join(' / ') ?? 'auto';
    const html = blockMarkup(stressBlock(block, variant));
    const areas = `--compact: ${escapeHtml(c)}; --wide: ${escapeHtml(w)}`;
    return `<div data-slot="agility-block" style="${areas}">${html}</div>`;
  });
  const id = escapeHtml(section.id);
  return `<!doctype html>
<html lang="en" dir="${variant === 'rtl' ? 'rtl' : 'ltr'}" data-skin="neutral" data-color-scheme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>M1 stress proof</title>
<link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="/base.css">
<link rel="stylesheet" href="/layout.css">
<style>
  bp-agility { font-family: var(--ui-font-sans, system-ui, sans-serif); }
  bp-agility [data-slot=agility-canvas] { --agility-cols: 8; }
  bp-agility [data-slot=agility-block] { grid-area: var(--compact); cursor: auto; overflow-wrap: anywhere; }
  @media (min-width: 768px) {
    bp-agility [data-slot=agility-canvas] { --agility-cols: 24; }
    bp-agility [data-slot=agility-block] { grid-area: var(--wide); }
  }
  h1 { font-size: 2rem; line-height: 1.25; }
  img { inline-size: 100%; }
  a { display: block; }
</style>
</head>
<body><main><bp-agility data-readonly>
<section id="${id}" data-section="${id}" data-slot="agility-canvas" style="${tokens}">${blocks.join('\n')}</section>
</bp-agility></main></body></html>`;
}

/** Serialized for CDP. Scroll metrics report overflow separately from the fractional layout box.
 * Under zoom every length is in window pixels (CSS pixels times zoom), so the frame's width stays the window's.
 * @param {Window & typeof globalThis} view @param {number} zoom @param {typeof pastBelow} below
 */
async function readLayout(view, zoom, below) {
  const { document, scrollX, scrollY } = view;
  await document.fonts.ready;
  const rect = (el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x: (x + scrollX) * zoom, y: (y + scrollY) * zoom, w: width * zoom, h: height * zoom };
  };
  const section = document.querySelector('[data-section]');
  const sectionId = section.getAttribute('data-section');
  const rows = Array.from(section.querySelectorAll('[data-block]'), (el) => {
    const id = el.getAttribute('data-block');
    const level = /^H[1-6]$/.test(el.tagName) ? Number(el.tagName[1]) : 0;
    const box = { block: id, ...rect(el) };
    const block = { id, section: sectionId };
    if (el.tagName === 'IMG') return { block: { ...block, kind: 'image', alt: el.getAttribute('alt') }, box };
    const { color, fontSize, fontWeight } = view.getComputedStyle(el);
    const pt = parseFloat(fontSize) * 0.75;
    const bg = view.getComputedStyle(el.closest('[data-slot=agility-block]')).backgroundColor;
    return {
      block: { ...block, kind: level ? 'heading' : 'text', ...(level && { level }), text: el.textContent.trim() },
      box: { ...box, content_w: box.w + Math.max(0, el.scrollWidth - el.clientWidth) * zoom,
        content_h: box.h + below(el, view) * zoom },
      color: { fg: color, bg, where: id, large: pt >= 18 || (pt >= 14 && Number(fontWeight) >= 700) },
    };
  });
  const scroll_w = document.documentElement.scrollWidth * zoom;
  return { rows, sections: { [sectionId]: rect(section) }, scroll_w };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Browser zoom as Chrome draws it: the CSS viewport is the window over zoom, at zoom device pixels per CSS pixel.
 * @param {string} url @param {number} port @param {number} timeoutMs @param {number} zoom
 */
async function measure(url, port, timeoutMs, zoom) {
  const page = await openPage(port, { timeoutMs });
  try {
    const resize = ({ w, h }) => page.send('Emulation.setDeviceMetricsOverride',
      { width: w / zoom, height: h / zoom, deviceScaleFactor: zoom, mobile: false });
    await resize(FRAMES[0]);
    const nav = await page.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(`M1 page did not open: ${nav.errorText}`);
    const loaded = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`;
    const end = Date.now() + timeoutMs;
    while (!(await page.evaluate(loaded).catch(() => false))) {
      if (Date.now() >= end) throw new Error('M1 page did not finish loading');
      await pause(50);
    }
    const frames = {}, colors = new Map();
    let blocks = [];
    for (const frame of FRAMES) {
      const { name, w, h } = frame;
      await resize(frame);
      const { rows, sections, scroll_w } = /** @type {Awaited<ReturnType<typeof readLayout>>} */ (
        await page.evaluate(`(${readLayout})(window, ${zoom}, ${pastBelow})`));
      (frames[name] ??= {})[w] = { viewport: { w, h }, sections, scroll_w, boxes: rows.map(({ box }) => box) };
      if (!blocks.length) blocks = rows.map(({ block }) => block);
      for (const { color } of rows) {
        if (!color) continue;
        const pair = { ...color, fg: rgbHex(color.fg), bg: rgbHex(color.bg) };
        colors.set(JSON.stringify(pair), pair);
      }
    }
    return { blocks, frames, colors: [...colors.values()], reading_order: blocks.map(({ id }) => id) };
  } finally {
    await page.close();
  }
}

/** @param {StressPage[]} pages @param {{ port: number, timeoutMs?: number }} options */
export async function judgeM1StressPages(pages, { port, timeoutMs = 60000 }) {
  if (!pages.length) throw new Error('no M1 pages to judge');
  const odd = pages.find(({ zoom = 1 }) => !(zoom >= 1));
  if (odd) throw new Error(`${odd.name}: zoom ${odd.zoom} is not a zoom`);
  const assets = new Map([
    ['/tokens.css', '../../node_modules/@barkpark/barkui/tokens.css'],
    ['/base.css', '../../node_modules/@barkpark/barkui/css/base.css'],
    ['/layout.css', '../../src/chrome/layout.css'],
  ].map(([path, file]) => [path, readFileSync(new URL(file, import.meta.url), 'utf8')]));
  const html = new Map(pages.map((page, i) => [`/${i}.html`, page.html]));
  const server = createServer(({ url }, res) => {
    const css = assets.get(url);
    const body = css ?? html.get(url);
    const mime = css === undefined ? 'text/html' : 'text/css';
    res.writeHead(body === undefined ? 404 : 200, { 'content-type': `${mime}; charset=utf-8` });
    res.end(body);
  });
  if (await chromeUp(port)) throw new Error(`Chrome is already running on port ${port}`);
  let pid;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = /** @type {import('node:net').AddressInfo} */ (server.address());
    pid = await startChrome(port, { waitMs: timeoutMs });
    if (!pid) throw new Error(`Chrome on port ${port} did not return a PID`);
    const results = [];
    for (const [i, { name, zoom = 1 }] of pages.entries()) {
      const url = `http://127.0.0.1:${address.port}/${i}.html`;
      const snapshot = await measure(url, port, timeoutMs, zoom);
      // The standalone fixture is captured again in a fresh tab for the judge's second surface.
      const { frames: canvas_frames } = await measure(url, port, timeoutMs, zoom);
      const proof = judge({ ...snapshot, canvas_frames, doc_id: `m1-${name}`, rev: 1,
        measured_at: new Date().toISOString() });
      results.push({ name, proof });
    }
    return results;
  } finally {
    try {
      await stopOwnedChrome(port, pid);
    } finally {
      await new Promise((resolve) => {
        server.close(() => resolve(undefined));
        server.closeAllConnections();
      });
    }
  }
}

/** @param {{ port: number, section?: Section, timeoutMs?: number }} options */
export async function runM1StressProof({ port, section = createM1Page(), timeoutMs = 60000 }) {
  const pages = VARIANTS.map((name) => ({ name, html: renderM1StressPage(section, name), zoom: ZOOM[name] }));
  const results = await judgeM1StressPages(pages, { port, timeoutMs });
  return { results, passed: results.every(({ proof }) => proof.status === 'pass') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runM1StressProof({ port: 26500 + (process.pid % 1000) });
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.passed ? 0 : 1;
}
