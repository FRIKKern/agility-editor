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
  /** @type {Map<string, Raster | null | undefined>} */ const images = new Map();
  /** @type {Map<string, FigureArt | null>} */ const arts = new Map();
  /** @type {{ id: string, alt: string, art: FigureArt }[]} */ let drawn = [];
  /** @type {readonly Pane[]} */ let order = [];
  let painted = '';

  /** @param {string} src */
  function pixels(src) {
    if (!images.has(src)) {
      images.set(src, undefined);
      read(doc, src).then((raster) => {
        images.set(src, raster);
        if (raster) onRead();
      }, () => images.set(src, null));
    }
    return images.get(src);
  }

  /** The art rows of each figure pane at `cols`, by block id, for renderTuiFrame. Starts reading new images.
   * @param {readonly Pane[]} panes @param {number} cols @returns {Record<string, string[]>} */
  function prepare(panes, cols) {
    order = panes;
    drawn = [];
    if (cols < ART_COLS) return {};
    for (const { id, block, fallback } of panes) {
      const src = fallback?.kind === 'media' && artSource(block?.src);
      const raster = src && pixels(src);
      if (!raster) continue;
      const key = `${cols}\n${src}`;
      if (!arts.has(key)) arts.set(key, figureArt(raster, cols - 4 - INDENT.length));
      const art = arts.get(key);
      if (art) drawn.push({ id, alt: fallback?.alt ?? '', art });
    }
    return Object.fromEntries(drawn.map(({ id, art }) => [id, art.rows]));
  }

  /** Write `frame` into `pre`, painting the art rows prepare() returned.
   * @param {HTMLElement} pre @param {string} frame */
  function paint(pre, frame) {
    const key = `${frame}\n${drawn.map(({ id }) => id).join('\n')}`;
    if (key === painted && pre.textContent === frame) return;
    painted = key;
    if (!drawn.length) {
      pre.textContent = frame;
      return;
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
  }

  return { prepare, paint };
}
