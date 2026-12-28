import { anchorFallback, isPageTopLink, urlAttribute } from './mail-links.js';
import { FALLBACK_ACTION } from './mail-article.js';
import { BUTTON_CLOSE, BUTTON_LINK, BUTTON_OPEN, chip } from './mail-cells.js';
import { ABSOLUTE, escape, LEAD_ACTION, relativeMailUrl, safeUrl, visible } from './mail-markup.js';
import { matches, opens, paragraph, plain, wellFormed } from './mail-render-read.js';

/** @import {Row} from './mail-links.js' */

/** @param {string} href @param {string} label @param {Row} row */
export function keepInlineLink(href, label, row) {
  if (isPageTopLink(href, row.sectionId)) row.note('page-top-link');
  else {
    if (anchorFallback(href, label, row)) return false;
    if (!relativeMailUrl(href)) return true;
    row.note({ kind: 'relative-action', href: wellFormed(href), label });
  }
  return false;
}

/** @param {unknown} href @param {unknown} label @param {Row} row @param {boolean} [lead] */
export function action(href, label, row, lead) {
  if (isPageTopLink(href, row.sectionId)) {
    if (row.pictures) {
      const words = plain(label);
      if (visible(words)) {
        row.note('message-top');
        return chip('#', escape(words));
      }
    }
    row.note('page-top-link');
    return '';
  }
  const words = plain(label);
  if (anchorFallback(href, words, row)) return paragraph(words);
  const relative = relativeMailUrl(href);
  if (relative) {
    row.note({ kind: 'relative-action', href: wellFormed(relative), label: words });
    return paragraph(words, lead ? (row.pictures ? FALLBACK_ACTION : LEAD_ACTION) : '');
  }
  const outside = typeof href === 'string' && matches(ABSOLUTE, href);
  // A Hero's action is the filled button; any other is Web's smaller chip, also for a fragment inside the message.
  if (lead && outside && visible(words))
    return `${BUTTON_OPEN}<a href="${escape(href)}"${BUTTON_LINK} dir="auto">${escape(words)}${BUTTON_CLOSE}`;
  if ((outside || (typeof href === 'string' && opens(href, '#') && safeUrl(href, true))) && visible(words))
    return chip(escape(href), escape(words));
  return `<a href="${urlAttribute(href)}" dir="auto">${escape(words)}</a>`;
}
