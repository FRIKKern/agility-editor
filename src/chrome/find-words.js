import { blockHtml } from '../canvas/page-render.js';
import { spliceHits } from '../core/doc-search-edit.js';
import { matcher } from '../core/doc-search-walk.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { shortLabel } from '../model/short-label.js';

/** @typedef {import('../core/doc-search.js').SearchBlock} Block */
/** @typedef {import('../core/doc-search.js').SearchDoc} SearchDoc */
/** @typedef {{ id: string, block: Block, text: string, label: string,
 *   spans: import('../core/doc-search.js').Match[] }} Hit */

const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/** Only the page writer's markup. Join runs across a link or emphasis, never across cells or lines.
 * Decode its five escapes after removing tags so literal angle brackets stay words.
 * @param {Block} block @param {SearchDoc} source */
function words(block, source) {
  const fields = 'schema' in source ? source.schema.fields : undefined;
  const shown = liveReaderBlock(block, fields, 'doc' in source ? source.doc : {});
  return blockHtml(shown, fields, new Set())
    .replace(/<(?:"[^"]*"|[^">])*>/g, tag => /^<\/?(?:em|a)\b/.test(tag) ? '' : '\n')
    .replace(/&(?:amp|lt|gt|quot|#39);/g, key => entities[key]).trim();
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

/** A stored caption can match even though it is a table cell that shows the word.
 * @param {SearchDoc} source @param {import('../core/doc-search.js').Patch} op
 * @param {ReturnType<typeof readerHits>} hits @param {string} value */
export function replacesShown(source, op, hits, value) {
  const hit = hits.get(op.id);
  if (!hit) return false;
  const expected = spliceHits(hit.text, hit.spans, 0, value).trim();
  return expected !== hit.text && words({ ...hit.block, ...op.patch }, source) === expected;
}
