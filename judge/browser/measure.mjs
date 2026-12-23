// Measure a static page in a headless Chrome into a snapshot the judge grades (shaped like
// judge/mutations/clean/snapshot.json). The page marks its parts: every [data-block] element is a block (h1-h6 a
// heading, img an image, anything else text), and its nearest [data-section] ancestor names its section.
// At each frame's viewport width it reads every block's box (page coordinates), the scroll content size of text and
// heading blocks, every section's box and the page's scroll width; once per frame it reads the computed text and
// background colour of each text and heading block. Blocks and reading order come from the first frame, in DOM order.
// Each frame also reads the root's text size (root_px), each grid section's column tracks and gap (columns), and
// each block's cell width (cell_w, the section child that holds it). fontPx sets the browser's text size, as a reader
// who enlarges text does: 32 is 200 %.
//
// CLI: node judge/browser/measure.mjs <page.html> <port>   prints the snapshot (a Chrome must be up on the port)
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openPage } from './cdp.mjs';
import { pastBelow } from './past-box.mjs';

export const FRAMES = [
  { name: 'phone', w: 320, h: 640 },
  { name: 'phone', w: 480, h: 720 },
  { name: 'tablet', w: 768, h: 800 },
  { name: 'desktop', w: 1280, h: 800 },
  { name: 'desktop', w: 1440, h: 900 },
];

/** Visible image rectangle in fractions of its natural dimensions. Runs in the browser.
 * @param {HTMLImageElement} img @param {Window} view */
export function imageCrop(img, view) {
  const { naturalWidth, naturalHeight } = img;
  if (!naturalWidth || !naturalHeight) return;
  const { objectFit, objectPosition } = view.getComputedStyle(img);
  if (objectFit === 'fill') return { x: 0, y: 0, w: 1, h: 1 };
  const match = /^([\d.]+)% ([\d.]+)%$/.exec(objectPosition);
  const { width, height } = img.getBoundingClientRect();
  if (objectFit !== 'cover' || !match || width <= 0 || height <= 0) return;
  const scale = Math.max(width / naturalWidth, height / naturalHeight);
  // CSS aligns the given percentage in the box with the same percentage on the scaled image.
  const axis = (size, natural, pct) => {
    const scaled = natural * scale;
    const start = Math.max(0, (scaled - size) * pct / 100) / scaled;
    return [start, Math.min(size / scaled, 1 - start)];
  };
  const [x, w] = axis(width, naturalWidth, Number(match[1]));
  const [y, h] = axis(height, naturalHeight, Number(match[2]));
  return { x, y, w, h };
}

// Runs in the page. Text and heading content sizes are the box plus any overflow (scroll size past client size, and
// downwards only what past-box.mjs doesn't forgive as a font's tall box), so a block whose content fits reads exactly
// its box, never a pixel over from rounding.
const IN_PAGE = `(async () => {
  await document.fonts.ready;
  const pastBelow = ${pastBelow};
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  };
  const sections = {}, columns = {};
  for (const s of document.querySelectorAll('[data-section]')) {
    sections[s.dataset.section] = box(s);
    const style = getComputedStyle(s);
    const tracks = style.gridTemplateColumns.split(' ').filter((t) => /px$/.test(t)).map(parseFloat);
    if (!/grid$/.test(style.display) || !tracks.length) continue;
    // A gap with a percentage in it computes to its formula, not px: then it is the room the tracks leave.
    const room = s.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const left = (room - tracks.reduce((sum, t) => sum + t, 0)) / Math.max(1, tracks.length - 1);
    const gap = /^[0-9.]+px$/.test(style.columnGap) ? parseFloat(style.columnGap) : left;
    columns[s.dataset.section] = { tracks, gap };
  }
  const background = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const v = getComputedStyle(n).backgroundColor;
      if (v !== 'transparent' && !/^rgba\\(.*,\\s*0\\)$/.test(v)) return v;
    }
    return 'rgb(255, 255, 255)';
  };
  return [...document.querySelectorAll('[data-block]')].map((el) => {
    const level = /^H[1-6]$/.test(el.tagName) ? Number(el.tagName[1]) : null;
    const kind = level ? 'heading' : el.tagName === 'IMG' ? 'image' : 'text';
    const block = { id: el.dataset.block, kind, section: el.closest('[data-section]')?.dataset.section };
    if (level) block.level = level;
    if (kind === 'image') block.alt = el.getAttribute('alt') ?? '';
    else block.text = el.textContent.trim();
    const b = { block: block.id, ...box(el) };
    const cell = el.closest('[data-section] > *');
    if (cell) b.cell_w = cell.getBoundingClientRect().width;
    let colour = null;
    if (kind !== 'image') {
      b.content_w = b.w + Math.max(0, el.scrollWidth - el.clientWidth);
      b.content_h = b.h + pastBelow(el, window);
      const s = getComputedStyle(el);
      const pt = parseFloat(s.fontSize) * 0.75;
      const large = pt >= 18 || (pt >= 14 && Number(s.fontWeight) >= 700);
      colour = { fg: s.color, bg: background(el), where: block.id, large };
    }
    return { block, box: b, colour };
  }).reduce((m, r) => {
    m.blocks.push(r.block); m.boxes.push(r.box); if (r.colour) m.colours.push(r.colour);
    return m;
  }, { blocks: [], boxes: [], colours: [], sections, columns, scroll_w: document.documentElement.scrollWidth,
    root_px: parseFloat(getComputedStyle(document.documentElement).fontSize) });
})()`;

// rgb(r, g, b) (or rgba with alpha 1) as #rrggbb. Any other value is kept as read, so the judge finds a colour it
// cannot grade (a see-through colour, a wide-gamut one) and calls the page incomplete instead of guessing.
export function rgbHex(value) {
  const m = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)\s*(?:,\s*1\s*)?\)$/.exec(String(value ?? ''));
  if (!m) return value;
  return `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {string} file the page, a local HTML file
 * @param {{ port: number, frames?: { name: string, w: number, h: number }[], docId?: string, rev?: number,
 *   now?: string, timeoutMs?: number, fontPx?: number }} options port: a headless Chrome's DevTools port; fontPx:
 *   the browser's text size in px for this tab (Chrome's own, 16, when not given)
 */
export async function measurePage(file, { port, frames = FRAMES, docId, rev = 1, now, timeoutMs = 30000, fontPx }) {
  if (!frames.length) throw new Error('no frames to measure');
  const url = pathToFileURL(resolve(file)).href;
  const page = await openPage(port, { timeoutMs });
  try {
    const metrics = (f) => page.send('Emulation.setDeviceMetricsOverride',
      { width: f.w, height: f.h, deviceScaleFactor: 1, mobile: false });
    await metrics(frames[0]);
    if (fontPx !== undefined) {
      if (!(fontPx > 0)) throw new Error(`text size ${fontPx} px is not a size`);
      await page.send('Page.setFontSizes', { fontSizes: { standard: fontPx, fixed: Math.round(fontPx * 13 / 16) } });
    }
    const nav = await page.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(`${file} did not open: ${nav.errorText}`);
    const loaded = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`;
    const end = Date.now() + timeoutMs;
    // Mid-navigation the page may have no context to evaluate in: that reads as not loaded yet.
    while (!(await page.evaluate(loaded).catch(() => false))) {
      if (Date.now() > end) throw new Error(`${file} did not load in ${timeoutMs / 1000} s`);
      await pause(50);
    }
    const snapshot = {
      doc_id: docId ?? `page-${basename(file).replace(/\.html?$/, '')}`, rev,
      measured_at: now ?? new Date().toISOString(),
      blocks: [], reading_order: [], colors: [], frames: {},
    };
    const seen = new Set();
    for (const f of frames) {
      await metrics(f);
      const m = await page.evaluate(IN_PAGE);
      if (f === frames[0]) {
        snapshot.blocks = m.blocks.map((b) => Object.fromEntries(Object.entries(b).filter(([, v]) => v != null)));
        snapshot.reading_order = m.blocks.map((b) => b.id);
      }
      (snapshot.frames[f.name] ??= {})[f.w] = {
        viewport: { w: f.w, h: f.h }, scroll_w: m.scroll_w, sections: m.sections, boxes: m.boxes,
        columns: m.columns, root_px: m.root_px,
      };
      for (const c of m.colours) {
        const pair = { fg: rgbHex(c.fg), bg: rgbHex(c.bg), where: c.where, ...(c.large ? { large: true } : {}) };
        const key = JSON.stringify(pair);
        if (!seen.has(key)) { seen.add(key); snapshot.colors.push(pair); }
      }
    }
    return snapshot;
  } finally {
    await page.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, port] = process.argv.slice(2);
  if (!file || !port) { console.error('usage: node judge/browser/measure.mjs <page.html> <port>'); process.exit(2); }
  console.log(JSON.stringify(await measurePage(file, { port: Number(port) }), null, 2));
}
