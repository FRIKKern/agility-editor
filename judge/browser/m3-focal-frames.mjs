// M3 "Focal points hold in every frame" on every surface that draws a figure: the editor canvas (renderCanvas with the
// editor's own stylesheet), the published page (live-page.mjs) and the dev server's /live page (dev-live-page.mjs),
// measured in real Chrome at the judge's five widths. judge/browser/m3-focal.test.mjs runs it.
import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { renderLive } from '../../scripts/lib/dev-live-page.mjs';
import { renderLiveCss, renderLiveHtml } from '../../scripts/lib/live-page.mjs';
import { openPage } from './cdp.mjs';
import { fixtureServer, navigate } from './m3-focal.mjs';
import { FRAMES, imageCrop } from './measure.mjs';

/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {'wide' | 'compact'} Frame */

// The editor canvas with only the editor's own stylesheet: no stand-in rule crops or stretches a picture.
const EDITOR_HTML = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/src/chrome/layout.css">
<style>
  body { margin: 0; }
  bp-agility { --ui-background: white; --ui-foreground: #1a1a1a; --ui-input: #1a1a1a; --ui-font-sans: sans-serif; }
</style>
<bp-agility data-readonly><section id="canvas" data-slot="agility-canvas"></section></bp-agility>`;

/** @param {string} type @param {Buffer} data */
function pngChunk(type, data) {
  const length = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * A w × h greyscale PNG data URL, a diagonal ramp, for the figure. A strip or a tower in the 2:1 figure crops one
 * axis hard, so a point near that axis's edge is lost by any crop that is not placed exactly on it.
 * @param {number} w @param {number} h
 */
export function rampPng(w, h) {
  const rows = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) rows[y * (w + 1) + 1 + x] = Math.round(255 * (x / w + y / h) / 2);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 0, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows)), pngChunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const BARKUI = ['tokens.css', 'css/base.css'];

/** The surfaces that draw a figure: the editor canvas, the published page and the dev server's /live page. */
export const SURFACES = /** @type {const} */ (['canvas', 'published', 'live']);

/**
 * What Chrome drew for one picture: the frame's column count, the computed crop CSS, the image box and the part of
 * the natural image it shows. object-fit fills the content box, and the published page pads its image, so the box
 * and imageCrop's crop are read inside the padding and border.
 * @param {HTMLImageElement} img @param {Element} grid @param {Window} browser @param {typeof imageCrop} readCrop
 */
async function readFigure(img, grid, browser, readCrop) {
  await browser.document.fonts.ready;
  await img.decode();
  const style = browser.getComputedStyle(img);
  const { objectFit, objectPosition, aspectRatio } = style;
  const edge = (/** @type {string[]} */ ...names) => names.reduce((sum, name) => sum + parseFloat(style[name]), 0);
  const { width, height } = img.getBoundingClientRect();
  const box = { w: width - edge('paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'),
    h: height - edge('paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth') };
  const { naturalWidth, naturalHeight } = img;
  const content = /** @type {any} */ ({ naturalWidth, naturalHeight,
    getBoundingClientRect: () => ({ width: box.w, height: box.h }) });
  const crop = readCrop(content, /** @type {any} */ ({ getComputedStyle: () => style })) ?? null;
  return { cols: browser.getComputedStyle(grid).gridTemplateColumns.split(' ').length, objectFit, objectPosition,
    aspectRatio, box, natural: { w: naturalWidth, h: naturalHeight }, crop };
}

/**
 * Draw `section` on the editor canvas in `frame` with the editor's own renderCanvas, then read its figure.
 * @param {Section} section @param {Frame} frame @param {Window} browser @param {typeof readFigure} read
 * @param {typeof imageCrop} readCrop @param {((section: Section) => void) | null} plant
 */
async function onCanvas(section, frame, browser, read, readCrop, plant) {
  if (plant) plant(section);
  const { renderCanvas } = await import(new URL('/src/canvas/grid.js', browser.location.href).href);
  const canvas = browser.document.querySelector('#canvas');
  renderCanvas(canvas, section, frame, { selected: [], lifted: null });
  if (canvas.getAttribute('data-frame') !== frame) throw new Error(`canvas did not render ${frame}`);
  return read(canvas.querySelector('[data-block-id="img"] img'), canvas, browser, readCrop);
}

const READ_LIVE = `(${readFigure})(document.querySelector('img[data-block="img"]'),
  document.querySelector('[data-section]'), window, ${imageCrop})`;

/**
 * Measure the figure `img` of `section` in real Chrome at every judge width on the editor canvas (the frame the
 * editor shows at that width), the published page (live-page.mjs) and the dev /live page (dev-live-page.mjs). Both
 * pages pick their frame by width themselves, through their own frame queries, so a derived frame is drawn as a
 * reader gets it. `focal`, JavaScript source, replaces the wide focal point first: a malformed point such as NaN or
 * a sparse array cannot travel as JSON, so the canvas gets the same source.
 * @param {{ port: number, section: Section, focal?: string, timeoutMs?: number }} options
 */
export async function measureFigureFrames({ port, section, focal, timeoutMs = 60000 }) {
  const json = JSON.stringify(section);
  const model = structuredClone(section);
  const plant = focal === undefined ? 'null'
    : `(section) => { section.layout.frames.wide.places.img.focal = ${focal}; }`;
  if (focal !== undefined) model.layout.frames.wide.places.img.focal = new Function(`return ${focal}`)();
  const css = (/** @type {string} */ body) => ({ type: 'text/css; charset=utf-8', body });
  // Each page with the stylesheets it ships with: BarkUI's tokens and base, and the published page's own sheet.
  /** @type {Map<string, string | { type: string, body: string }>} */
  const pages = new Map();
  for (const file of BARKUI) {
    pages.set(`/barkui/${file}`, css(readFileSync(new URL(`../../node_modules/@barkpark/barkui/${file}`,
      import.meta.url), 'utf8')));
  }
  pages.set('/live.css', css(renderLiveCss(model)));
  pages.set('/editor', EDITOR_HTML);
  pages.set('/published', renderLiveHtml(model));
  pages.set('/live', renderLive({ section: model }));
  const server = fixtureServer(pages);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  const page = await openPage(port, { timeoutMs });
  try {
    const { port: httpPort } = /** @type {import('node:net').AddressInfo} */ (server.address());
    /** @type {Record<typeof SURFACES[number], Record<number, Awaited<ReturnType<typeof readFigure>>>>} */
    const drawn = { canvas: {}, published: {}, live: {} };
    for (const surface of SURFACES) {
      await navigate(page, `http://127.0.0.1:${httpPort}/${surface === 'canvas' ? 'editor' : surface}`, timeoutMs);
      for (const { w, h } of FRAMES) {
        await page.send('Emulation.setDeviceMetricsOverride',
          { width: w, height: h, deviceScaleFactor: 1, mobile: false });
        /** @type {Frame} */ const frame = w < 768 ? 'compact' : 'wide';
        drawn[surface][w] = await page.evaluate(surface === 'canvas'
          ? `(${onCanvas})(${json}, ${JSON.stringify(frame)}, window, ${readFigure}, ${imageCrop}, ${plant})`
          : READ_LIVE);
      }
    }
    return drawn;
  } finally {
    await page.close();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve(undefined)));
  }
}
