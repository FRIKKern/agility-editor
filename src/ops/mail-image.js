// How Email draws a picture: an image with its alt, its description in words where Web shows it inline, or its
// caption alone when it has no alt. Each choice a reader would miss is noted on the row (mail-links.js).
import { safePageUrl } from '../model/page-url.js';
import { pageAddress, urlAttribute } from './mail-links.js';
import { DESCRIPTION_STYLE, escape, IMAGE_STYLE, relativeMailUrl, visible } from './mail-markup.js';
import { optionalParagraph, paragraph, plain } from './mail-text.js';

/** @typedef {import('../model/binding.js').DocValues} Data */
/** @import {Row} from './mail-links.js' */

// Mail never carries a data: URL. An image Web can show inline reads as its description (Stage 1, ADR 0008).
const embedded = (src) => /^data:/i.test(safePageUrl(src, true));

/** @param {Data} media @param {Row} row */
export function mailImage({ src, alt, caption, decorative }, row) {
  // Keep the ledger row and any bound field markers with no visible image.
  if (src == null || (typeof src === 'string' && !src.trim())) {
    row.note('image-omitted');
    return (visible(alt) ? paragraph(alt) : '') + optionalParagraph(caption) || '<p></p>';
  }
  const bare = decorative === true || decorative === 'yes';
  // Where mail apps block images, one without alt shows as its file name or nothing at all, and a caption is not
  // a description: leave it out and say so (Stage 1, ADR 0008). A decorative image has empty alt by design.
  if (!bare && !visible(alt)) {
    row.note({ kind: 'image-no-alt', label: plain(caption) });
    return optionalParagraph(caption) || '<p></p>';
  }
  const words = bare || !visible(alt) ? '' : alt, describe = embedded(src);
  if (describe && words) row.note('image-description');
  // A site path goes out at an https page address; another address lists it.
  const local = !describe && relativeMailUrl(src), full = local && pageAddress(local, row.pageUrl);
  if (local && !full && row.pageUrl) row.note({ kind: 'relative-image', href: local.toWellFormed(), label: words });
  const media = describe ? words && paragraph(`Image: ${words}`, DESCRIPTION_STYLE)
    : `<img src="${urlAttribute(full || src)}" alt="${escape(words)}"${IMAGE_STYLE}>`;
  return media + optionalParagraph(caption) || '<p></p>';
}
