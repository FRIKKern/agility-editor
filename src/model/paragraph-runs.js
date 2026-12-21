import { safeActionUrl } from './page-url.js';
import { ownList, ownRecord } from './own-data.js';

/** @typedef {{ text: string, italic?: boolean, href?: string }} Run */
/** The editable subset of portable documents. Never flatten an unsupported document on edit.
 * @param {unknown} value @returns {Run[] | undefined} */
export function paragraphRuns(value) {
  const blocks = ownList(ownRecord(value).blocks);
  if (blocks.length !== 1) return;
  const block = ownRecord(blocks.items[0]);
  if (block.type === 'text' && typeof block.text === 'string') return [{ text: block.text }];
  const content = ownList(block.content);
  if (block.type !== 'paragraph' || content.length !== content.items.length) return;
  /** @type {Run[]} */ const runs = [];
  for (let i = 0; i < content.length; i++) {
    const item = ownRecord(content.items[i]);
    const { text } = item, marks = ownList(item.marks ?? []);
    if (item.type !== 'text' || typeof text !== 'string' || marks.length !== marks.items.length) return;
    /** @type {Run} */ const run = { text };
    for (let j = 0; j < marks.length; j++) {
      const { type, href } = ownRecord(marks.items[j]);
      if (type === 'italic') run.italic = true;
      else if (type === 'link' && safeActionUrl(href)) run.href = safeActionUrl(href);
      else return;
    }
    runs.push(run);
  }
  return runs;
}

/** @param {Run[]} runs */
export function portableParagraph(runs) {
  /** @type {Run[]} */ const merged = [];
  for (const run of runs) {
    const last = merged.at(-1);
    if (last && !!run.italic === !!last.italic && run.href === last.href) last.text += run.text;
    else merged.push({ ...run });
  }
  return { blocks: [{ type: 'paragraph', content: merged.map(({ text, italic, href }) => ({
    type: 'text', text, marks: [...(italic ? [{ type: 'italic' }] : []), ...(href ? [{ type: 'link', href }] : [])],
  })) }] };
}

/** @param {unknown} value @param {(words: string) => string} escape */
export function paragraphMarkup(value, escape) {
  return paragraphRuns(value)?.map(({ text, italic, href }) => {
    const words = escape(text);
    const body = italic ? `<em>${words}</em>` : words;
    return href ? `<a href="${escape(href)}">${body}</a>` : body;
  }).join('');
}
