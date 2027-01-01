// What the page renderer (page-render.js) draws with. grid.js gives the same names to the editor, but it also loads the
// canvas, with its focus and open texts, and a page for visitors has no use for that.
import { hasText } from '../model/block-words.js';
import { EMPTY_READER_COPY } from '../model/reader-words.js';

export { figureCropStyle, figureHtml } from './figure.js';
export { formHtml } from './form.js';
export { articleAttribute, effectiveFrame, resolvePlaces, sectionPadding, tokenVar } from './frames.js';
export { proseHtml } from './prose.js';
// Keep heading targets separate from ids reserved for notes. Generated ids never take a later form's -preview-note.
// A list of ids splits at these five spaces only; an id with another space, such as U+00A0, is one id and is kept.
export class PageIds extends Set {
  constructor(anchors, sections = []) {
    super(anchors);
    this.used = new Set([...this, ...sections.map(id => String(id).replace(/[\0\ud800-\udfff]/gu, '\ufffd'))]);
    this.next = 0;
  }
  note(id) {
    let name = `${id}-preview-note`;
    while (/[\t\n\f\r \0\ud800-\udfff]/u.test(name) || this.used.has(name)) name = `form-note-${++this.next}`;
    this.used.add(name);
    return name;
  }
}

/** Whether a block's markup holds anything to see: words, a picture, a table or a line.
 * @param {string} html */
export const shows = (html) => /<(?:hr|img|table)\b/.test(html) || hasText(html.replace(/<[^>]*>/g, ''));

/** Keep the link target even when there is no box to draw. The id and heading are already escaped.
 * @param {boolean} say @param {string} [id] @param {string} [heading] */
export function emptySection(say, id, heading = '') {
  const mark = id === undefined ? '' : ` data-section="${id}" id="${id}"`;
  if (!say && !heading) return `<section${mark}></section>`;
  const copy = say ? `<p>${EMPTY_READER_COPY}</p>` : '';
  return `<section${mark} data-live-empty><div data-block="live-empty">${heading}${copy}</div></section>`;
}
