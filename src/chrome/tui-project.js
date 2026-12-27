// What the Terminal preview draws for a section and what its frame must show (the Terminal preview and the surface
// parity checks share it): the focus plan, the panes, and each block's expected label, heading level, detail,
// destination and list.
import { auditTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { canvasLabel } from '../model/block-name.js';
import { hasText } from '../model/block-words.js';
import { isImageBlock } from '../model/image-name.js';
import { ownData, ownRecord } from '../model/own-data.js';
import { emptyReaderBlock } from '../model/reader-words.js';
import { getTypeContract } from '../model/type-contracts.js';
import { paneDetail, paneExpectation } from '../ops/tui-render.js';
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
  const kept = section.blocks.filter(block => {
    if (block.type !== 'cards') return block.type !== 'video' && !emptyReaderBlock(block);
    // Ask the catalog about the whole body, before taking a label. The generic reader flattens every path.
    if (paneDetail({ block, title: '' }).length) return true;
    const { items, slots, ...rest } = ownRecord(block);
    return !emptyReaderBlock(rest);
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

// Frame validation compares rows with pane expectations. Also check the source, in case both missed the same words.
const catalog = new Set(['rich-text', 'text', 'eyebrow', 'pullquote', 'hero', 'table', 'code', 'card', 'cards',
  'columns', 'expandable', 'steps', 'tabs', 'toc', 'gallery']);
const copyFields = new Set(['heading', 'text', 'content', 'title', 'body', 'alt', 'caption', 'label', 'action',
  'code', 'summary', 'prompt', 'value', 'header', 'head', 'columns', 'rows', 'cells', 'items', 'inline', 'runs',
  'intro', 'attribution', 'href', 'children', 'steps', 'tabs', 'blocks']);

export function leftOut(block, pane) {
  if (!catalog.has(block.type)) return false;
  const fold = text => text.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
  // Count the label only when it took the place of an authored row. “Tabs” cannot supply a missing “Tab”.
  const first = pane && paneDetail({ block, title: '' })[0];
  const label = first === fold(pane?.label ?? '') ? first : '';
  let shown = fold([label, ...(pane?.detail ?? [])].join(' '));
  const parts = [], visited = new Set();
  function collect(value, key, depth, parent = null) {
    if (depth > 64) return false;
    if (value && typeof value === 'object') {
      if (visited.has(value)) return true;
      visited.add(value);
      const data = ownData(value);
      if (!data) return false;
      const type = typeof data.type === 'string' ? data.type : '';
      const isBlock = value === block || ['blocks', 'children', 'columns'].includes(key);
      const fields = isBlock && catalog.has(type) ? getTypeContract(type).fields : null;
      const aliases = type === 'code' ? ['code', 'text', 'content', 'value'] : ['text', 'content'];
      const active = aliases.find(field => data[field] != null);
      return Object.keys(data).every(k => {
        if (fields && !fields.some(field => field.split('.')[0] === k)
          && !(type === 'card' && ['heading', 'body', 'text', 'content', 'media', 'action'].includes(k))) return true;
        if (fields && aliases.includes(k) && k !== active) return true;
        if (type === 'link' && k === 'title' && (data.text ?? data.label) != null) return true;
        if (key === 'slots' && parent.type !== 'cards') {
          const overrides = k === 'title' ? ['heading', 'title'] : k === 'body' ? ['text', 'body', 'content'] : [k];
          if (overrides.some(field => parent[field] != null)) return true;
        }
        if (k === 'value' && ['columns', 'rows', 'cells', 'head', 'header'].includes(key)
          && ['header', 'label', 'text', 'content'].some(field => data[field] != null)) return true;
        return collect(data[k], Array.isArray(value) ? key : k, depth + 1, data);
      });
    }
    if (copyFields.has(key) && typeof value === 'string' && fold(value)) {
      parts.push(key === 'href' && value === '#' ? 'top of page' : fold(value));
    }
    return true;
  }
  if (!collect(block, '', 0)) return true;
  // Match long phrases first, consuming each occurrence only once, even when two cards say the same thing.
  for (const part of parts.sort((a, b) => b.length - a.length)) {
    if (!shown.includes(part)) return true;
    shown = shown.replace(part, '\0');
  }
  return false;
}
