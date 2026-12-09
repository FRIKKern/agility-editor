// The Terminal preview's figures as pictures. At ART_COLS columns and wider, a figure whose image the page can read
// (a path on its own server, or an image saved in the page: artSource) draws as half-block art above its caption, as
// a truecolor terminal shows it; narrower, or until the image is read, it keeps its `[figure: alt]` stand-in. The
// frame text stays plain: each art cell is one "▀", painted here with its upper and lower colours. A reader of the
// region hears the alt text.
import { ART_CELL, ART_COLS, artSource, figureArt } from '../ops/tui-figure-art.js';
import { INDENT } from '../ops/tui-rows.js';

/** @typedef {import('../ops/tui-figure-art.js').FigureArt} FigureArt */
/** @typedef {import('../ops/tui-art.js').Raster} Raster */
/** @typedef {import('../ops/tui-render.js').TuiNode} Pane */
/** @typedef {(doc: Document, src: string) => Promise<Raster | null>} ReadPixels */
/** @typedef {{ raster?: Raster | null, arts: Map<number, FigureArt | null> }} ImageEntry */
/** @typedef {{ id: string, alt: string, art: FigureArt }} Drawing */

// A larger image is scaled down before it is read: the art never needs more than a few hundred samples a side.
const MAX_SIDE = 256;

/** @param {readonly number[]} pixel */
const hex = (pixel) => '#' + pixel.map((channel) => channel.toString(16).padStart(2, '0')).join('');

/** The image at `src` as rows of pixels, over the page's ground where it is transparent, or null when it failed to
 * load or its pixels cannot be read. @type {ReadPixels} */
export async function readPixels(doc, src) {
  const view = doc.defaultView;
  if (!view?.Image) return null;
  try {
    const image = new view.Image();
    image.src = src;
    await image.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = doc.createElement('canvas');
    Object.assign(canvas, { width, height });
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = view.getComputedStyle(doc.body).backgroundColor;
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    return Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => {
      const at = (y * width + x) * 4;
      return /** @type {const} */ ([data[at], data[at + 1], data[at + 2]]);
    }));
  } catch {
    return null;
  }
}

/**
 * @param {Document} doc @param {() => void} onRead redraws once an image has been read
 * @param {ReadPixels} [read] how an image becomes pixels (tests supply their own)
 */
export function createTuiFigures(doc, onRead, read = readPixels) {
  /** @type {Map<string, ImageEntry>} */ const images = new Map();
  /** @type {Drawing[]} */ let drawn = [];
  /** @type {Drawing[]} */ let painted = [];
  /** @type {Set<string>} */ let ids = new Set();
  /** @type {readonly Pane[]} */ let order = [];
  const scheme = doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)');
  let dark = scheme?.matches;
  scheme?.addEventListener('change', onRead);

  /** @param {string} src */
  function image(src) {
    const cached = images.get(src);
    if (cached) return cached;
    /** @type {ImageEntry} */ const entry = { arts: new Map() };
    images.set(src, entry);
    read(doc, src).catch(() => null).then((raster) => {
      // Ignore reads from an evicted source, including a read in the previous colour scheme.
      if (images.get(src) !== entry) return;
      entry.raster = raster;
      if (raster) onRead();
    });
    return entry;
  }

  /** The art rows of each figure pane at `cols`, by block id, for renderTuiFrame. Starts reading new images.
   * @param {readonly Pane[]} panes @param {number} cols @returns {Record<string, string[]>} */
  function prepare(panes, cols) {
    order = panes;
    drawn = [];
    if (dark !== scheme?.matches) {
      images.clear();
      dark = scheme?.matches;
    }
    const sources = panes.map(({ block, fallback }) => fallback?.kind === 'media' ? artSource(block?.src) : '');
    const active = new Set(sources);
    for (const src of images.keys()) if (!active.has(src)) images.delete(src);
    if (cols < ART_COLS) return {};
    for (const [index, { id, fallback }] of panes.entries()) {
      const src = sources[index];
      if (!src) continue;
      const { raster, arts } = image(src);
      if (!raster) continue;
      if (!arts.has(cols)) arts.set(cols, figureArt(raster, cols - 4 - INDENT.length));
      const art = arts.get(cols);
      if (art) drawn.push({ id, alt: fallback?.alt ?? '', art });
    }
    return Object.fromEntries(drawn.map(({ id, art }) => [id, art.rows]));
  }

  /** Paint the frame and return the ids whose art was painted.
   * @param {HTMLElement} pre @param {string} frame @returns {ReadonlySet<string>} */
  function paint(pre, frame) {
    if (pre.textContent === frame && drawn.length === painted.length && drawn.every(({ id, alt, art }, i) =>
      id === painted[i].id && alt === painted[i].alt && art === painted[i].art)) return ids;
    painted = drawn;
    ids = new Set();
    if (!drawn.length || !frame) {
      pre.textContent = frame;
      return ids;
    }
    const nodes = [];
    let text = '', pane = -1, row = 0;
    const lead = 2 + INDENT.length;
    for (const line of frame.split('\n')) {
      if (/^[┌┏]/.test(line)) [pane, row] = [pane + 1, 0];
      const figure = drawn.find(({ id }) => id === order[pane]?.id);
      const cells = figure?.art.cells[row];
      if (!cells || line.slice(lead, lead + cells.length) !== figure.art.rows[row]) {
        text += line + '\n';
        continue;
      }
      nodes.push(text + line.slice(0, lead));
      if (row === 0) {
        ids.add(figure.id);
        const name = doc.createElement('span');
        name.setAttribute('role', 'img');
        name.setAttribute('aria-label', figure.alt);
        nodes.push(name);
      }
      for (let at = 0; at < cells.length;) {
        const [upper, lower] = cells[at];
        let end = at + 1;
        while (end < cells.length && hex(cells[end][0]) === hex(upper) && hex(cells[end][1]) === hex(lower)) end++;
        const span = doc.createElement('span');
        span.setAttribute('aria-hidden', 'true');
        span.textContent = ART_CELL.repeat(end - at);
        span.style.cssText = 'display: inline-block; vertical-align: top; block-size: 1lh; color: transparent; ' +
          `background: linear-gradient(${hex(upper)} 50%, ${hex(lower)} 50%);`;
        nodes.push(span);
        at = end;
      }
      text = line.slice(lead + cells.length) + '\n';
      row++;
    }
    nodes.push(text.slice(0, -1));
    pre.replaceChildren(...nodes);
    return ids;
  }

  function destroy() {
    scheme?.removeEventListener('change', onRead);
    images.clear();
  }

  return { prepare, paint, destroy };
}
