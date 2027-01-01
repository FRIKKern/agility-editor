import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openPage } from '../../judge/browser/cdp.mjs';
import { FRAMES, measurePage } from '../../judge/browser/measure.mjs';
import { EMPTY_PAGE } from '../../src/canvas/empty-page.js';
import { EMPTY_READER_COPY, readerSectionTitle } from '../../src/model/reader-words.js';
import { assetDocument, withAssetBase } from './barkui-serve.mjs';
import { narrowCss } from '../../src/canvas/narrow-page.js';
import { wideFrom } from '../../src/geometry/column-limit.js';
import { LIVE_CSS, liveSurface } from './dev-live-page.mjs';
import { LARGE_FRAMES, LARGE_PX } from './large-text.mjs';

export { FRAMES };
export { LARGE_LAW, largeTextFindings, withLargeText } from './large-text.mjs';

async function captureCanvases(origin, port, { section, fields, values = {} }) {
  const page = await openPage(port);
  try {
    const url = `${origin}/`;
    const nav = await page.send('Page.navigate', { url });
    if (nav.errorText) throw new Error(nav.errorText);
    const until = Date.now() + 10000;
    const ready = `location.href === ${JSON.stringify(url)} && !!customElements.get('bp-agility')`;
    while (!(await page.evaluate(ready).catch(() => false))) {
      if (Date.now() > until) throw new Error('Editor did not load.');
      await new Promise((done) => setTimeout(done, 50));
    }
    return await page.evaluate(`(async (section, fields, values) => {
  const { REFUSED_SLOT, renderCanvas, unshownFrame } = await import('/src/canvas/grid.js');
  const { EMPTY_SLOT } = await import('/src/canvas/empty-page.js');
  const { liveReaderBlock } = await import('/src/model/reader-words.js');
  // Filled blocks are drawn with their fields' values, as the author's canvas and the live page draw them.
  // The live page leaves individual gaps as empty cells and gives a wholly empty page a reader message.
  const gone = new Set(section.blocks.filter((block) => !liveReaderBlock(block, fields, values)).map(({ id }) => id));
  if (gone.size && gone.size === section.blocks.length) {
    section.blocks = [];
    section.layout.relations = [];
    for (const frame of Object.values(section.layout.frames)) frame.places = {};
  }
  const el = document.createElement('bp-agility');
  document.body.append(el);
  el.section = section;
  const frames = {};
  for (const frame of ['compact', 'wide']) {
    el.frame = frame;
    const canvas = el.querySelector('[data-slot=agility-canvas]').cloneNode(false);
    // Take content, placement and the article marker from the renderer. Discard editor viewport and type overrides.
    canvas.removeAttribute('style');
    renderCanvas(canvas, section, frame, { selected: [], lifted: null, showTypeNames: false, fields, values });
    for (const chrome of canvas.querySelectorAll('[data-resize]')) chrome.remove();
    // The live page draws a refused picture's frame with words for readers, not the canvas's fix.
    const escape = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    for (const frame of canvas.querySelectorAll('[data-slot=' + REFUSED_SLOT + ']')) {
      const id = frame.closest('[data-block-id]')?.dataset.blockId;
      const block = section.blocks.find((block) => block.id === id) ?? {};
      frame.outerHTML = unshownFrame(liveReaderBlock(block, fields, values) ?? block, escape);
    }
    for (const item of canvas.children) {
      if (item.dataset.slot === EMPTY_SLOT) {
        item.dataset.block = 'live-empty';
        continue;
      }
      if (gone.has(item.dataset.blockId)) {
        item.replaceChildren();
        continue;
      }
      const content = item.querySelector('figure > img, :scope > [data-hero] > :first-child') ?? item.firstElementChild;
      content.dataset.block = item.dataset.blockId;
    }
    frames[frame] = canvas.outerHTML;
  }
  return { frames, empty: !section.blocks.length };
})(${JSON.stringify(section)}, ${JSON.stringify(fields)}, ${JSON.stringify(values)})`);
  } finally {
    await page.close();
  }
}

/** @param {unknown} error @returns {'timeout' | 'unknown'} */
export function measurementFailure(error) {
  // CDP and the static page measurer describe their deadlines in Error messages.
  if (!(error instanceof Error)) return 'unknown';
  const { name, message } = error;
  const deadline = /^(Editor did not load\.|\w+\.\w+ had no answer in [\d.]+ s|.+\.html did not load in [\d.]+ s)$/;
  const navigation = /^(?:.+\.html did not open: )?net::ERR_(?:CONNECTION_)?TIMED_OUT$/;
  if (name === 'TimeoutError' || deadline.test(message) || navigation.test(message)) return 'timeout';
  return 'unknown';
}

export class LiveMeasurementError extends Error {
  constructor(cause) {
    super(String(cause?.message ?? cause), { cause });
    this.reason = measurementFailure(cause);
  }
}

/** @param {string} file /live, saved @param {number} port @param {{ name: string, w: number, h: number }[]} frames
 * @param {number} [fontPx] the browser's text size */
export async function measureLive(file, port, frames, fontPx = undefined) {
  try {
    return await measurePage(file, { port, frames, docId: 'm1', fontPx });
  } catch (error) {
    throw new LiveMeasurementError(error);
  }
}

/** /live at 200 % text, for the large-text pass (large-text.mjs). @param {string} file @param {number} port */
export const measureLarge = (file, port) => measureLive(file, port, LARGE_FRAMES, LARGE_PX);

/** Compare the same block even when the two renderers return their blocks in a different order. */
function differentWords(blocks, liveBlocks) {
  const liveById = new Map(liveBlocks.map((block) => [block.id, block]));
  return blocks.filter(({ id, text, alt }) => {
    const live = liveById.get(id);
    if (!live) return false;
    return (typeof text === 'string' && typeof live.text === 'string' && text !== live.text)
      || (typeof alt === 'string' && typeof live.alt === 'string' && alt !== live.alt);
  }).map(({ id }) => id);
}

export async function measureCanvases(origin, port, draft, { frames, liveBlocks, dir, links }) {
  const canvasFrames = {};
  /** @type {Map<string, import('../../src/core/proof-findings.js').ProofFinding>} */
  const skipped = new Map();
  const drop = (reason, sizes, blockId = undefined) => {
    const key = `${reason}:${blockId ?? ''}`;
    const finding = skipped.get(key) ?? {
      law: 'incomplete', reason, widths: [], ...(blockId !== undefined && { blockId }),
    };
    for (const { w } of sizes) if (!finding.widths.includes(w)) finding.widths.push(w);
    skipped.set(key, finding);
  };
  const onError = (sizes) => (error) => {
    console.error(error);
    drop(measurementFailure(error), sizes);
  };
  const canvases = await captureCanvases(origin, port, draft).catch(onError(frames));
  const readerCopy = readerSectionTitle(draft.section) + EMPTY_READER_COPY;
  const expected = canvases?.empty && liveBlocks.length === 1 && liveBlocks[0].id === 'live-empty'
    && liveBlocks[0].text === readerCopy ? [{ ...liveBlocks[0], text: EMPTY_PAGE }] : liveBlocks;
  const live = JSON.stringify(expected);
  for (const [frame, markup] of Object.entries(canvases?.frames ?? {})) {
    const sizes = frames.filter(({ w }) => (w < wideFrom(draft.section)) === (frame === 'compact'));
    if (!sizes.length) continue;
    const path = join(dir, `${frame}.html`);
    await writeFile(path, withAssetBase(assetDocument(liveSurface(markup), {
      css: LIVE_CSS + narrowCss(draft.section, frame, '[data-slot=agility-canvas]'), links }), origin));
    const measured = await measurePage(path, { port, frames: sizes }).catch(onError(sizes));
    if (!measured) continue;
    if (JSON.stringify(measured.blocks) !== live) {
      const ids = differentWords(measured.blocks, expected);
      for (const id of ids) drop('text-mismatch', sizes, id);
      if (!ids.length) drop('unknown', sizes);
      continue;
    }
    for (const { name, w } of sizes) {
      const canvas = measured.frames[name]?.[w];
      if (canvas) (canvasFrames[name] ??= {})[w] = canvas;
      else drop('unknown', [{ w }]);
    }
  }
  return { canvasFrames, dropped: [...skipped.values()] };
}
