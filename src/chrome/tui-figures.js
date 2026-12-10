// The Terminal preview's figures as pictures. At ART_COLS columns and wider, a figure whose image the page can read
// (a path on its own server, or an image saved in the page: artSource) draws as half-block art above its caption, as
// a truecolor terminal shows it, sized to its own pane, a column's when it sits in a band (tui-bands.js); narrower,
// or until the image is read, it keeps its `[figure: alt]` stand-in. The frame text stays plain: each art cell is one
// "▀", painted here with its upper and lower colours. A reader of the region hears the alt text.
import { GUTTER, paneGroups, readBands } from '../ops/tui-bands.js';
import { width } from '../ops/tui-cells.js';
import { ART_CELL, ART_COLS, artSource, figureArt } from '../ops/tui-figure-art.js';
import { INDENT } from '../ops/tui-rows.js';

/** @typedef {import('../ops/tui-figure-art.js').FigureArt} FigureArt */
/** @typedef {import('../ops/tui-art.js').Raster} Raster */
/** @typedef {import('../ops/tui-render.js').TuiNode} Pane */
/** @typedef {(doc: Document, src: string, ground?: string) => Promise<Raster | null>} ReadPixels */
/** @typedef {{ generation: number, raster?: Raster | null, arts: Map<number, FigureArt | null> }} ImageEntry */
/** @typedef {{ id: string, alt: string, art: FigureArt, left: number }} Drawing */

// A larger image is scaled down before it is read: the art never needs more than a few hundred samples a side.
const MAX_SIDE = 256;

/** @param {readonly number[]} pixel */
const hex = (pixel) => '#' + pixel.map((channel) => channel.toString(16).padStart(2, '0')).join('');

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Where `cells` cells into `line` starts in the string, or -1 when a glyph straddles that edge.
 * @param {string} line @param {number} cells */
function cellIndex(line, cells) {
  let used = 0;
  for (const { segment, index } of GRAPHEMES.segment(line)) {
    if (used >= cells) return used === cells ? index : -1;
    used += width(segment);
  }
  return used === cells ? line.length : -1;
}

/** The image at `src` as rows of pixels, over the Terminal frame's ground, or null when it failed to
 * load or its pixels cannot be read. @type {ReadPixels} */
export async function readPixels(doc, src, ground) {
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
    context.fillStyle = ground || 'Canvas';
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
 * @param {HTMLElement} [frame] the Terminal frame whose ground shows through transparent pixels
 */
export function createTuiFigures(doc, onRead, read = readPixels, frame) {
  /** @type {Map<string, ImageEntry>} */ const images = new Map();
  /** @type {Drawing[]} */ let drawn = [];
  /** @type {Drawing[]} */ let painted = [];
  /** @type {Set<string>} */ let ids = new Set();
  /** @type {readonly Pane[]} */ let order = [];
  let frameCols = 0;
  const view = doc.defaultView;
  const scheme = view?.matchMedia?.('(prefers-color-scheme: dark)');
  const background = () => frame?.isConnected ? view?.getComputedStyle?.(frame).backgroundColor : undefined;
  let dark = scheme?.matches, ground = background(), generation = 0;
  scheme?.addEventListener('change', onRead);
  const observer = frame && view?.MutationObserver && new view.MutationObserver((changes) => {
    if (changes.some(({ target }) => target.contains(frame)) && background() !== ground) onRead();
  });
  observer?.observe(doc, { subtree: true, attributeFilter: ['data-color-scheme', 'data-theme'] });

  /** @param {string} src */
  function image(src) {
    const cached = images.get(src);
    if (cached?.generation === generation) return cached;
    // Keep the last raster and its art while the new scheme's read is pending.
    /** @type {ImageEntry} */
    const entry = { generation, raster: cached?.raster, arts: cached?.arts ?? new Map() };
    images.set(src, entry);
    read(doc, src, ground).catch(() => null).then((raster) => {
      if (images.get(src) !== entry || entry.generation !== generation) return;
      const hadRaster = Boolean(entry.raster);
      entry.raster = raster;
      entry.arts.clear();
      if (raster || hadRaster) onRead();
    });
    return entry;
  }

  /** The art rows of each figure pane at `cols`, by block id, for renderTuiFrame. Starts reading new images.
   * @param {readonly Pane[]} panes @param {number} cols @returns {Record<string, string[]>} */
  function prepare(panes, cols) {
    order = panes;
    frameCols = cols;
    drawn = [];
    const currentGround = background();
    if (dark !== scheme?.matches || ground !== currentGround) {
      generation++;
      dark = scheme?.matches;
      ground = currentGround;
    }
    const sources = panes.map(({ block, fallback }) => fallback?.kind === 'media' ? artSource(block?.src) : '');
    const active = new Set(sources);
    for (const src of images.keys()) if (!active.has(src)) images.delete(src);
    if (cols < ART_COLS) return {};
    // Each pane's left edge and the cells inside its border and indent, as renderTuiFrame lays them out.
    /** @type {Map<Pane, { left: number, inner: number }>} */ const places = new Map();
    for (const { columns, widths } of paneGroups(panes, cols)) {
      let left = 0;
      columns.forEach((column, at) => {
        for (const pane of column) places.set(pane, { left, inner: widths[at] - 4 - INDENT.length });
        left += widths[at] + GUTTER.length;
      });
    }
    for (const [index, pane] of panes.entries()) {
      const src = sources[index];
      if (!src) continue;
      const { raster, arts } = image(src);
      if (!raster) continue;
      const { left, inner } = places.get(pane);
      if (!arts.has(inner)) arts.set(inner, figureArt(raster, inner));
      const art = arts.get(inner);
      if (art) drawn.push({ id: pane.id, alt: pane.fallback?.alt ?? '', art, left });
    }
    return Object.fromEntries(drawn.map(({ id, art }) => [id, art.rows]));
  }

  /** Paint the frame and return the ids whose art was painted: every art row found in its own pane, at its column.
   * @param {HTMLElement} pre @param {string} frame @returns {ReadonlySet<string>} */
  function paint(pre, frame) {
    if (pre.textContent === frame && drawn.length === painted.length && drawn.every(({ id, alt, art }, i) =>
      id === painted[i].id && alt === painted[i].alt && art === painted[i].art)) return ids;
    painted = drawn;
    ids = new Set();
    const panes = drawn.length && frame ? readBands(frame, frameCols, () => {}) : undefined;
    const lines = frame.split('\n'), runs = [];
    for (const figure of panes ? drawn : []) {
      const pane = panes[order.findIndex(({ id }) => id === figure.id)], { rows } = figure.art, found = [];
      for (let line = pane ? pane.top + 1 : 0; pane && line < pane.bottom && found.length < rows.length; line++) {
        const at = cellIndex(lines[line], figure.left + 2 + INDENT.length), row = found.length;
        if (at >= 0 && lines[line].startsWith(rows[row], at)) found.push({ line, at, figure, row });
      }
      if (found.length === rows.length) runs.push(...found);
    }
    if (!runs.length) {
      pre.textContent = frame;
      return ids;
    }
    runs.sort((a, b) => a.line - b.line || a.at - b.at);
    const starts = [0];
    for (const line of lines) starts.push(starts[starts.length - 1] + line.length + 1);
    const nodes = [];
    let from = 0;
    for (const { line, at, figure, row } of runs) {
      const start = starts[line] + at, cells = figure.art.cells[row];
      nodes.push(frame.slice(from, start));
      if (row === 0) {
        ids.add(figure.id);
        const name = doc.createElement('span');
        name.setAttribute('role', 'img');
        name.setAttribute('aria-label', figure.alt);
        nodes.push(name);
      }
      for (let cell = 0; cell < cells.length;) {
        const [upper, lower] = cells[cell];
        let end = cell + 1;
        while (end < cells.length && hex(cells[end][0]) === hex(upper) && hex(cells[end][1]) === hex(lower)) end++;
        const span = doc.createElement('span');
        span.setAttribute('aria-hidden', 'true');
        span.textContent = ART_CELL.repeat(end - cell);
        span.style.cssText = 'display: inline-block; vertical-align: top; block-size: 1lh; color: transparent; ' +
          `background: linear-gradient(${hex(upper)} 50%, ${hex(lower)} 50%);`;
        nodes.push(span);
        cell = end;
      }
      from = start + cells.length;
    }
    nodes.push(frame.slice(from));
    pre.replaceChildren(...nodes.filter((node) => node !== ''));
    return ids;
  }

  function destroy() {
    scheme?.removeEventListener('change', onRead);
    observer?.disconnect();
    images.clear();
  }

  return { prepare, paint, destroy };
}
