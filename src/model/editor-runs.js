// The bridge between a paragraph as Agility stores it and the shared paper editor's blocks (decision 0011). Only
// Agility's own form is ever written back: a plain string, or runs of words with italic and a safe link. The editor's
// form stays in the open box, so changing the editor's version changes no stored word.
import { ownList, ownRecord } from './own-data.js';
import { paragraphRuns, portableParagraph } from './paragraph-runs.js';
import { safeActionUrl } from './page-url.js';

/** @typedef {import('./paragraph-runs.js').Run} Run */

/** An unbound paragraph's words as runs; undefined when any of it is more than italic and links.
 * @param {unknown} block @returns {Run[] | undefined} */
export function storedRuns(block) {
  const { type, heading, text, content } = ownRecord(block);
  if (type !== 'paragraph' || typeof heading === 'string') return undefined;
  // Two texts at once: a save would keep only one of them.
  if (text != null && content != null) return undefined;
  if (typeof text === 'string') return [{ text }];
  if (text == null && content == null) return [];
  // A plain `content` string is an earlier draft's placeholder. Only the plain text box knows it.
  const doc = ownRecord(text ?? content), inner = ownRecord(ownList(doc.blocks).items[0]);
  // An old single text that also holds a list: italic would have no room.
  return inner.type === 'text' && inner.content != null ? undefined : paragraphRuns(doc);
}

/** Runs as they are saved: no empty run, equal neighbours joined, no space at either end. @param {Run[]} runs */
export function cleanRuns(runs) {
  /** @type {Run[]} */ const out = [];
  for (const { text, italic, href } of runs) {
    const last = out.at(-1);
    if (!text) continue;
    if (last && !!last.italic === !!italic && last.href === href) last.text += text;
    else out.push({ text, ...(italic && { italic }), ...(href && { href }) });
  }
  while (out.length && !(out[0].text = out[0].text.trimStart())) out.shift();
  for (let last = out.at(-1); last && !(last.text = last.text.trimEnd()); last = out.at(-1)) out.pop();
  return out;
}

/** The field a paragraph of these runs holds: a plain string as before, unless a word is italic or linked.
 * @param {Run[]} runs @returns {{ text: string } | { content: ReturnType<typeof portableParagraph> }} */
export const paragraphBody = (runs) => runs.some((run) => run.italic || run.href)
  ? { content: portableParagraph(runs) } : { text: runs.map((run) => run.text).join('') };

/** @param {Run[]} a @param {Run[]} b */
export const sameRuns = (a, b) => JSON.stringify(cleanRuns(a)) === JSON.stringify(cleanRuns(b));

/** Runs as one of the editor's paragraphs. @param {string} id @param {Run[]} runs */
export function editorBlock(id, runs) {
  return { id, type: 'paragraph', content: runs.filter((run) => run.text).map(({ text, italic, href }) => {
    const words = { type: 'text', value: text };
    const inner = italic ? { type: 'em', children: [words] } : words;
    return href ? { type: 'link', href, children: [inner] } : inner;
  }) };
}

/** Every word in one of the editor's blocks, in order. Italic and safe links stay; any other mark or part goes, its
 * words never do. @param {unknown} block @param {(href: unknown) => string} [address] the address a link may have, or
 *   '' for none @returns {Run[]} */
export function editorRuns(block, address = safeActionUrl) {
  /** @type {Run[]} */ const runs = [];
  const walk = (/** @type {unknown} */ value, /** @type {Omit<Run, 'text'>} */ look) => {
    if (Array.isArray(value)) {
      for (const item of ownList(value).items) walk(item, look);
      return;
    }
    const node = ownRecord(value), next = { ...look };
    if (node.type === 'em') next.italic = true;
    if (node.type === 'link' && address(node.href)) next.href = address(node.href);
    if (node.type === 'text' && typeof node.value === 'string') runs.push({ text: node.value, ...next });
    else if (typeof node.text === 'string') runs.push({ text: node.text, ...next });
    for (const part of [node.content, node.children, node.items, node.rows, node.cells]) if (part) walk(part, next);
  };
  walk(block, {});
  return runs;
}

/** One of the editor's blocks as paragraphs: a list gives one for each item, in order, so no two run together.
 * @param {unknown} block @param {(href: unknown) => string} [address] @returns {Run[][]} */
export function editorParagraphs(block, address) {
  const node = ownRecord(block);
  if (!Array.isArray(node.items)) return [editorRuns(block, address)];
  const inner = ownList(node.items).items.flatMap((item) => editorParagraphs(item, address));
  return node.content ? [editorRuns({ ...node, items: undefined }, address), ...inner] : inner;
}
