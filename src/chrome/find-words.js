import { blockHtml } from '../canvas/page-render.js';
import { freshSet, spliceHits, write } from '../core/doc-search-edit.js';
import { searchReader } from '../core/doc-search-read.js';
import { leaves, matcher } from '../core/doc-search-walk.js';
import { saidAddress } from '../model/page-url.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { fold, shortLabel } from '../model/short-label.js';

/** @typedef {import('../core/doc-search.js').SearchBlock} Block */
/** @typedef {import('../core/doc-search.js').SearchDoc} SearchDoc */
/** @typedef {{ id: string, block: Block, text: string, label: string,
 *   spans: import('../core/doc-search.js').Match[] }} Hit */

const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = text => text.replace(/&(?:amp|lt|gt|quot|#39);/g, key => entities[key]);

/** Only the page writer's markup. Join runs across a link or emphasis, never across cells or lines.
 * Decode its five escapes after removing tags so literal angle brackets stay words.
 * @param {Block} block @param {SearchDoc} source */
function words(block, source) {
  const fields = 'schema' in source ? source.schema.fields : undefined;
  const shown = liveReaderBlock(block, fields, 'doc' in source ? source.doc : {});
  if (shown?.type === 'paragraph' && typeof shown.heading !== 'string' && typeof shown.text === 'string')
    return shown.text.trim();
  // A plain block tree still names the empty picture frame. A page omits it.
  if (!shown && !block.binding && (block.type === 'figure' || block.type === 'image')
    && !('layout' in ('section' in source ? source.section : source)) && typeof block.alt === 'string')
    return block.alt.trim();
  const names = [];
  const text = blockHtml(shown, fields, new Set()).replace(/<(?:"[^"]*"|[^">])*>/g, tag => {
    if (tag.startsWith('<img ')) return '\n' + (tag.match(/ alt="([^"]*)"/)?.[1] ?? '') + '\n';
    const name = tag.match(/ aria-label="([^"]+)"/)?.[1];
    if (name && !tag.includes('role="img"')) {
      // Skip default group names and the address already printed by an address link.
      const href = tag.match(/ href="([^"]+)"/)?.[1];
      if (href) names.push(name.slice(0, -saidAddress(href).length - 2));
      else if (!/^(Contents|Columns|Table|Media|Card)$/.test(name) || name === block.title || name === block.caption)
        names.push(name);
    }
    return /^<\/?(?:em|a)\b/.test(tag) ? '' : '\n';
  });
  const printed = decode(text).trim();
  if (!names.length) return printed;
  // A table or card often repeats one printed line as its name.
  const lines = new Set(printed.split('\n').map(line => shortLabel(line.trim())));
  return [printed, ...names.map(decode).filter(name => name && !lines.has(name))].join('\n').trim();
}

/** A plain block tree can group separately selectable blocks. On a page, all the words inside a
 * block (including closed tabs) belong to that one block.
 * @param {Block[]} blocks @returns {Generator<Block>} */
function* grouped(blocks) {
  for (const block of blocks) {
    if (block.type === 'group' && Array.isArray(block.blocks)) yield* grouped(block.blocks);
    else yield block;
  }
}

/** @param {SearchDoc} source */
export function readerBlocks(source) {
  const tree = 'section' in source ? source.section : source;
  const blocks = 'layout' in tree ? tree.blocks : grouped(tree.blocks);
  return Array.from(blocks, block => ({ block, text: words(block, source) }));
}

/** @param {ReturnType<typeof readerBlocks>} blocks @param {string} query */
export function readerHits(blocks, query) {
  const find = matcher(query);
  /** @type {Map<string, Hit>} */ const hits = new Map();
  for (const { block, text } of blocks) {
    const id = block.id, spans = find.spans(id, 'text', text, 0);
    if (spans.length) hits.set(id, { id, block, text, spans, label: 'Select ' + shortLabel(text) });
  }
  return hits;
}

/** Number the candidate matches on a copy. One drawing tells us which are visible,
 * even in list items or a name cut short for a screen reader. Only write those.
 * @param {SearchDoc} source @param {Hit} hit @param {Record<string, unknown>} patch @param {string} value */
function visiblePatch(source, hit, patch, value) {
  const { spend } = searchReader(), fresh = freshSet();
  const tokens = /\uE000\d+\uE001/g, used = new Set(hit.text.match(tokens));
  const find = matcher(hit.spans[0].match), changes = new Map();
  let index = 0, probe = hit.block;
  for (const { path, text } of leaves(patch, [], [], spend)) {
    const old = path.reduce((part, key) => part[key], hit.block);
    if (typeof old !== 'string' || old === text) continue;
    let token;
    do token = '\uE000' + index++ + '\uE001'; while (used.has(token));
    const spans = find.spans(hit.id, '', old, 0);
    probe = /** @type {Block} */ (write(probe, path, 0, spliceHits(old, spans, 0, token), spend, fresh));
    changes.set(token, { path, old, spans, count: 0, visible: [] });
  }

  const wanted = new Map(hit.spans.map(span => [span.start, span]));
  const local = [];
  let extra = 0;
  for (const token of words(probe, source).matchAll(tokens)) {
    const change = changes.get(token[0]);
    if (!change || change.count === change.spans.length) continue;
    const span = change.spans[change.count++], here = wanted.get(token.index - extra);
    if (here?.match === span.match) {
      change.visible.push(span);
      local.push(here);
    }
    extra += token[0].length - span.match.length;
  }

  /** @type {Record<string, unknown>} */ const kept = {};
  let next = hit.block;
  for (const { path, old, visible } of changes.values()) {
    if (!visible.length) continue;
    next = /** @type {Block} */ (write(next, path, 0, spliceHits(old, visible, 0, value), spend, fresh));
    kept[path[0]] = next[path[0]];
  }
  return { kept, local };
}

/** Check the actual result: a stored caption must never stand in for a visible cell.
 * @param {SearchDoc} source @param {import('../core/doc-search.js').Patch} op
 * @param {Hit} hit @param {string} value */
export function shownReplacement(source, op, hit, value) {
  const expected = spliceHits(hit.text, hit.spans, 0, value).trim();
  if (expected === hit.text) return;
  const keys = Object.keys(op.patch), original = hit.block[keys[0]];
  if (keys.length === 1 && typeof original === 'string' && hit.text.includes(original.trim())
    && words({ ...hit.block, ...op.patch }, source) === expected) return { op, complete: true };

  const { kept, local } = visiblePatch(source, hit, op.patch, value);
  if (!local.length) return;
  const after = words({ ...hit.block, ...kept }, source);
  if (after === hit.text) return;
  // Removing a word can leave spaces that a list or caption folds away.
  const complete = after === expected || fold(after) === fold(expected);
  if (!complete && fold(after) !== fold(spliceHits(hit.text, local, 0, value).trim())) return;
  return { op: { ...op, patch: kept }, complete };
}
