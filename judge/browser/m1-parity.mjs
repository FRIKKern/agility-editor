import { rmSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { chromeUp, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { blockLabel, resolvePlaces, tokenVar } from '../../src/canvas/grid.js';
import { startServer } from '../../src/element/chrome-harness.mjs';
import { createM1Page } from '../../src/model/m1-page.js';
import { judge } from '../judge.mjs';
import { openPage } from './cdp.mjs';
import { rgbHex } from './measure.mjs';

/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {import('../../src/model/types.js').Block} Block */
/** @typedef {Awaited<ReturnType<typeof openPage>>} Page */

export const FIVE_WIDTHS = [
  { name: 'compact', w: 320, h: 640 },
  { name: 'compact', w: 480, h: 720 },
  { name: 'wide', w: 768, h: 800 },
  { name: 'wide', w: 1280, h: 800 },
  { name: 'wide', w: 1440, h: 900 },
];

const BLOCK = '[data-block-id]';

/** @param {unknown} value */
const htmlText = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** @param {Block} block */
function liveContent(block) {
  if (block.type === 'heading' || typeof block.heading === 'string') {
    const level = typeof block.level === 'number' ? Math.min(6, Math.max(1, Math.round(block.level))) : 2;
    return `<h${level}>${htmlText(block.heading ?? block.text ?? blockLabel(block))}</h${level}>`;
  }
  if (block.type === 'figure' || block.type === 'image') {
    const img = typeof block.src === 'string' && block.src
      ? `<img src="${htmlText(block.src)}" alt="${htmlText(block.alt ?? '')}">` : '';
    const caption = htmlText(block.caption ?? block.text ?? blockLabel(block));
    return `<figure>${img}<figcaption>${caption}</figcaption></figure>`;
  }
  const text = htmlText(typeof block.text === 'string' ? block.text
    : typeof block.content === 'string' ? block.content : blockLabel(block));
  return block.type === 'action' && typeof block.href === 'string'
    ? `<p><a href="${htmlText(block.href)}">${text}</a></p>` : `<p>${text}</p>`;
}

/** @param {Section} section @param {string} name */
function frameCss(section, name) {
  const { cols } = section.layout.frames[name];
  const places = resolvePlaces(section, name);
  let row = Math.max(1, ...Object.values(places).map(({ area }) => area[2]));
  return [
    `section { --agility-cols: ${cols}; }`,
    ...section.blocks.map(({ id }, i) => {
      const place = places[id];
      const area = place?.area ?? [row, 1, row + 1, cols + 1];
      if (!place) row += 1;
      const selector = `section > :nth-child(${i + 1})`;
      const z = Number.isInteger(place?.z) ? `z-index: ${place.z};` : '';
      const position = place?.focal?.map((n) => `${Math.round(n * 100)}%`).join(' ');
      return `${selector} { grid-area: ${area.join(' / ')}; ${z} }`
        + `\n${selector} img { object-position: ${position ?? '50% 50%'}; }`;
    }),
  ].join('\n');
}

/** @param {Section} section @param {string} barkCss */
function liveHtml(section, barkCss) {
  const { row, gap } = section.layout.grid;
  return `<!doctype html><html lang="en" data-skin="neutral" data-color-scheme="light">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'">
<title>M1 page</title>
<style>${barkCss}
main {
  --agility-unit: var(--ui-spacing, 0.25rem);
  --agility-row-s: calc(var(--agility-unit)*8);
  --agility-row-m: calc(var(--agility-unit)*12);
  --agility-row-l: calc(var(--agility-unit)*16);
  --agility-gap-s: calc(var(--agility-unit)*2);
  --agility-gap-m: calc(var(--agility-unit)*4);
  --agility-gap-l: calc(var(--agility-unit)*6);
  padding: calc(var(--agility-unit)*3);
  font-family: var(--ui-font-sans);
}
:is(section, ${BLOCK}) {
  position: relative;
  border: 1px solid var(--ui-border);
  background-color: var(--ui-background);
}
section {
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--agility-cols), minmax(0, 1fr));
  grid-auto-rows: minmax(${tokenVar(row, 'row-m')}, auto);
  gap: ${tokenVar(gap, 'gap-m')};
  padding: var(--agility-gap-s);
}
${BLOCK} { min-width: 0; padding: calc(var(--agility-unit)*3); color: var(--ui-foreground); }
${BLOCK} > :first-child { margin-block: 0; }
${BLOCK} img { display: block; max-width: 100%; height: auto; }
${frameCss(section, 'wide')}
@media (width < 768px) { ${frameCss(section, 'compact')} }
</style>
<main><section id="${htmlText(section.id)}" data-section>
${section.blocks.map((block) => `<div data-block-id="${htmlText(block.id)}">${liveContent(block)}</div>`).join('\n')}
</section></main></html>`;
}

/** @param {string} url @param {number} timeoutMs */
async function barkStyles(url, timeoutMs) {
  const read = async (path) => {
    const response = await fetch(new URL(path, url), { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.text();
  };
  const styles = [...(await read('/')).matchAll(/href="([^"]+\/(?:web|tokens|base)\.css)"/g)];
  return (await Promise.all(styles.map(([, path]) => read(path)))).join('\n');
}

// Runs in Chrome. Coordinates are relative to the section.
/**
 * @param {Window} view @param {string | null} frame @param {string} sectionId
 * @param {ReturnType<typeof resolvePlaces>} places
 */
async function readSurface(view, frame, sectionId, places) {
  const { document } = view;
  const editor = frame && document.querySelector('bp-agility');
  if (editor) editor.setAttribute('frame', frame);
  const root = frame ? editor?.querySelector('[data-slot="agility-canvas"]') : document.querySelector('[data-section]');
  if (!root) throw new Error('Missing M1 section');
  await document.fonts.ready;
  await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
  const origin = root.getBoundingClientRect();
  const boxes = [], blocks = [], colors = [];
  for (const el of root.querySelectorAll(frame ? '[data-slot="agility-block"]' : '[data-block-id]')) {
    const id = el.getAttribute('data-block-id');
    const content = el.firstElementChild;
    const img = content?.querySelector('img');
    const level = /^H[1-6]$/.test(content?.tagName ?? '') ? Number(content.tagName[1]) : undefined;
    const image = content?.tagName === 'FIGURE';
    const text = image ? content.querySelector('figcaption') : content?.querySelector('a') ?? content;
    const [fx, fy] = places[id]?.focal ?? [0.5, 0.5];
    const focal = image ? { x: fx, y: fy } : undefined;
    blocks.push({ id, section: sectionId, kind: level ? 'heading' : image ? 'image' : 'text', ...(level && { level }),
      ...(image ? { alt: img?.alt ?? '', focal } : { text: text?.textContent.trim() ?? '' }) });
    const { x, y, width: w, height: h } = el.getBoundingClientRect();
    // A decoded, uncropped image exposes its full source.
    const fullImage = img?.naturalWidth && img.naturalHeight && view.getComputedStyle(img).objectFit === 'fill';
    boxes.push({ block: id, x: x - origin.x, y: y - origin.y, w, h,
      content_w: w + Math.max(0, el.scrollWidth - el.clientWidth),
      content_h: h + Math.max(0, el.scrollHeight - el.clientHeight),
      ...(focal && { focal }), ...(fullImage && { crop: { x: 0, y: 0, w: 1, h: 1 } }) });
    if (text) {
      const style = view.getComputedStyle(text);
      const pt = parseFloat(style.fontSize) * 0.75;
      const large = pt >= 18 || (pt >= 14 && Number(style.fontWeight) >= 700);
      let bg = style.backgroundColor;
      for (let parent = text.parentElement; parent && bg === 'rgba(0, 0, 0, 0)'; parent = parent.parentElement) {
        bg = view.getComputedStyle(parent).backgroundColor;
      }
      colors.push({ fg: style.color, bg, where: id, large });
    }
  }
  return { blocks, colors, measurement: {
    viewport: { w: view.innerWidth, h: view.innerHeight }, scroll_w: document.documentElement.scrollWidth,
    cols: view.getComputedStyle(root).gridTemplateColumns.split(' ').length, boxes,
    sections: { [sectionId]: { x: 0, y: 0, w: origin.width, h: origin.height } },
  } };
}

/** @param {Page} page @param {Section} section @param {boolean} canvas */
async function capture(page, section, canvas) {
  const frames = {}, blocks = [], colors = [];
  for (const { name, w, h } of FIVE_WIDTHS) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    const args = JSON.stringify([canvas ? name : null, section.id, resolvePlaces(section, name)]);
    /** @type {Awaited<ReturnType<typeof readSurface>>} */
    const sample = await page.evaluate(`(${readSurface})(window, ...${args})`);
    (frames[name] ??= {})[w] = sample.measurement;
    blocks.push(sample.blocks);
    colors.push(...sample.colors);
  }
  return { frames, blocks, colors };
}

/** @param {{ port: number, section?: Section, timeoutMs?: number }} options */
export async function measureM1Parity({ port, section = createM1Page(), timeoutMs = 30000 }) {
  const { url, close } = await startServer();
  let page;
  try {
    const html = liveHtml(section, await barkStyles(url, timeoutMs));
    page = await openPage(port, { timeoutMs });
    const { frameTree } = await page.send('Page.getFrameTree');
    await page.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    const live = await capture(page, section, false);
    const { errorText } = await page.send('Page.navigate', { url });
    if (errorText) throw new Error(errorText);
    const ready = `document.readyState === 'complete' && !!customElements.get('bp-agility')`;
    const end = Date.now() + timeoutMs;
    while (!(await page.evaluate(ready).catch(() => false))) {
      if (Date.now() > end) throw new Error('Editor harness did not load');
      await pause(25);
    }
    const props = { skin: 'neutral', scheme: 'light', readOnly: true, section };
    await page.evaluate(`document.querySelector('#mount').append(Object.assign(
      document.createElement('bp-agility'), ${JSON.stringify(props)}))`);
    const canvas = await capture(page, section, true);
    const order = section.blocks.map(({ id }) => id);
    const observed = [...live.blocks, ...canvas.blocks].map((list) => list.map(({ id }) => id));
    const expected = JSON.stringify(order);
    const mismatch = observed.find((ids) => JSON.stringify(ids) !== expected);
    // Document focal metadata comes from the wide frame.
    const wide = new Map(live.blocks.at(-1).map((b) => [b.id, b]));
    const pairs = [...live.colors, ...canvas.colors].map(({ fg, bg, ...pair }) => ({ ...pair,
      fg: rgbHex(fg), bg: rgbHex(bg) }));
    const colors = [...new Map(pairs.map((pair) => [JSON.stringify(pair), pair])).values()];
    const snapshot = { doc_id: `m1-${section.id}`, rev: 1, measured_at: new Date().toISOString(),
      blocks: order.map((id) => wide.get(id) ?? { id, section: section.id }), reading_order: mismatch ?? order,
      colors, frames: live.frames, canvas_frames: canvas.frames };
    return { snapshot, bundle: judge(snapshot) };
  } finally {
    await (page ? page.close().finally(close) : close());
  }
}

/** @template T @param {number} port @param {() => Promise<T>} run */
export async function withM1Chrome(port, run) {
  if (await chromeUp(port)) throw new Error(`Chrome already on ${port}`);
  let pid;
  try {
    pid = await startChrome(port);
    if (!pid) throw new Error('No Chrome PID');
    return await run();
  } finally {
    try {
      if (pid) {
        try { process.kill(-pid, 'SIGTERM'); } catch { process.kill(pid, 'SIGTERM'); }
        for (let i = 0; i < 50 && await chromeUp(port); i++) await pause(100);
        if (await chromeUp(port)) process.kill(pid, 'SIGKILL');
      }
    } finally {
      rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = 22000 + (process.pid % 1500);
  const { bundle } = await withM1Chrome(port, () => measureM1Parity({ port }));
  console.log(JSON.stringify(bundle, null, 2));
  process.exitCode = Number(bundle.status !== 'pass');
}
