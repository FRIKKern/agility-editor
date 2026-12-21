// Plain lines as the runs of one paragraph, the rich spelling every surface reads (paragraph-runs.js).
import { matches, push } from './plain-tools.js';
import { plainLines } from './plain-words.js';

/** @typedef {import('./plain-read.js').Run} Run */

const OPENS = /^(?:https?:\/\/|mailto:|tel:)/i;
/** The line after words that were cut short. @type {Run[]} */
export const MORE = [{ text: 'The rest is too long to show here.', italic: true }];

/** The runs' text. @param {readonly Run[]} runs */
export function textOf(runs) {
  let text = '';
  for (let i = 0; i < runs.length; i++) text += runs[i].text;
  return text;
}

/** Lines as runs with a break between them. Plain neighbours are one run, so a long block stays a small paragraph.
 * @param {readonly Run[][]} lines */
export function broken(lines) {
  /** @type {Run[]} */ const runs = [];
  let plain = '';
  const flush = () => { if (plain) push(runs, { text: plain }); plain = ''; };
  for (let i = 0; i < lines.length; i++) {
    if (i) plain += '\n';
    for (let j = 0; j < lines[i].length; j++) {
      const run = lines[i][j];
      if (run.href || run.italic) { flush(); push(runs, run); } else plain += run.text;
    }
  }
  flush();
  return runs;
}

/** Runs as the one rich paragraph every surface reads. @param {readonly Run[]} runs @param {boolean} anyLink */
export function richText(runs, anyLink) {
  /** @type {object[]} */ const content = [];
  for (let i = 0; i < runs.length; i++) {
    const { text, href, italic } = runs[i];
    /** @type {object[]} */ const marks = [];
    if (italic) push(marks, { type: 'italic' });
    if (href && (anyLink || matches(OPENS, href))) push(marks, { type: 'link', href });
    push(content, { type: 'text', text, marks });
  }
  return { blocks: [{ type: 'paragraph', content }] };
}

/** A rich value's runs, and a line that says so when it was cut short. @param {unknown} value */
export function plainRuns(value) {
  const { lines, cut } = plainLines({ type: 'paragraph', text: value });
  if (cut) push(lines, MORE);
  return broken(lines);
}
