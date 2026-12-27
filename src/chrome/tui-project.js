// What the Terminal preview draws for a section and what its frame must show (the Terminal preview and the surface
// parity checks share it): the focus plan, the panes, and each block's expected label, heading level, detail,
// destination and list.
import { blockHtml } from '../canvas/page-render.js';
import { listLines } from '../model/list-items.js';
import { auditTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { canvasLabel } from '../model/block-name.js';
import { hasText } from '../model/block-words.js';
import { isImageBlock } from '../model/image-name.js';
import { ownRecord } from '../model/own-data.js';
import { emptyReaderBlock, liveReaderBlock } from '../model/reader-words.js';
import { mediaStandIn, paneDetail, paneExpectation, paneList } from '../ops/tui-render.js';
import { transformWebToTui } from '../ops/tui-transform.js';

/** @typedef {Parameters<typeof planTuiFlow>[0]} WebSection */

/** @param {ReturnType<typeof transformWebToTui>['nodes'][number]} pane */
export function paneFocusName({ id, title, block, fallback }) {
  // A divider's rule is drawn, not said: the focus line names it as the canvas does.
  if (isImageBlock(block) || block.type === 'divider') return canvasLabel(block);
  return [title, block.label, block.name, fallback?.alt].find((word) => word !== id && hasText(word));
}

/** @param {WebSection} section @param {Parameters<typeof planTuiFlow>[1]} options @param {unknown} links */
export function project(section, options, links) {
  // A video is left out, as Email and /live leave it out: a terminal can't play it (tuiParity says so).
  const kept = section.blocks.flatMap(block => {
    if (block.type !== 'cards' && block.type !== 'card') {
      return block.type !== 'video' && !emptyReaderBlock(block) ? [block] : [];
    }
    // The generic reader and flow copier flatten every path. Leave empty shared branches behind.
    if (paneDetail({ block, title: '' }).length) return [block];
    const { items, slots, body, ...rest } = ownRecord(block);
    return emptyReaderBlock(rest) ? [] : [rest];
  });
  const shown = { ...section, blocks: kept };
  const plan = planTuiFlow(shown, options);
  const { nodes: panes } = transformWebToTui(shown, options);
  const byId = new Map(panes.map((pane) => [pane.id, pane]));
  const blocks = plan.readingOrder.map((id) => {
    const pane = byId.get(id), { fallback, title } = pane;
    // A callout's title and body and a quote's attribution are each required, so a pane that drops one differs.
    return { ...paneExpectation(pane, section.id), figure: fallback?.kind === 'media', detail: paneDetail(pane),
      ...(typeof title === 'string' && { label: title }) };
  });
  return { plan, panes, blocks, byId, shown, sectionId: section.id, linkIssues: auditTuiFocus(plan, links).length };
}

// Ask the two readers which fields they use. Give each piece of copy its own identity on a private reader
// copy, so neither a generated number nor another field with the same spelling can supply a missing word.
const copyFields = new Set(['heading', 'text', 'content', 'title', 'body', 'alt', 'caption', 'label', 'name',
  'action', 'code', 'summary', 'prompt', 'question', 'description', 'placeholder', 'options', 'submit', 'value',
  'header', 'head', 'columns', 'rows', 'cells', 'items', 'inline', 'runs', 'intro', 'attribution', 'children',
  'steps', 'tabs', 'blocks']);

export function leftOut(block, fields, sectionId, kept) {
  const copy = liveReaderBlock(block, fields);
  if (!copy) return false;
  const seen = new Set();
  let next = 0;
  function mark(value, field) {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const key of Object.keys(value)) {
      const name = Array.isArray(value) ? field : key, item = value[key];
      if (typeof item === 'string' && copyFields.has(name) && hasText(item)) {
        value[key] = `\uE000${++next}\uE001`;
      } else mark(item, name);
    }
  }
  mark(copy, '');
  if (!next) return false;
  const tokens = /\uE000\d+\uE001/g;
  const web = blockHtml(copy, fields, new Set(), undefined, sectionId).match(tokens);
  if (!web) return false;
  if (!kept) return true;
  const section = { type: /** @type {const} */ ('section'), id: sectionId, blocks: [copy] };
  const [pane] = transformWebToTui(section, { cols: 80 }).nodes;
  const list = paneList(pane);
  const words = [pane.title, ...paneDetail(pane), ...(list ? listLines(list).map(line => line.text) : [])];
  if (pane.fallback) words.push(mediaStandIn(pane));
  const shown = new Set(words.join(' ').match(tokens));
  return web.some(token => !shown.has(token));
}
