// What a reader of the email gets instead of what Web shows, in an author's words: Differences from Web (ADR 0008
// Stage 1).
import { missingAltText } from '../model/image-name.js';
import { shortLabel } from '../model/short-label.js';

const FALLBACK_COPY = {
  'image-omitted': 'Image left out. Add one to show it in Email.',
  'image-description': 'Image shown as its description. ' +
    'Choose a readable image file or give it a web address.',
  'message-top': 'Links to the top of this email. Some mail apps ignore links within a message.',
  'page-top-link': 'Link to the top of the page left out: an email has no page top.',
};

/** An action's row leads with its name (nameDash), so only a link inside another block names its words.
 * @param {import('../ops/mail-render.js').MailFallback} fallback @param {boolean} isAction */
export function fallbackCopy(fallback, isAction) {
  const { kind } = fallback;
  if (kind === 'relative-action' || kind === 'broken-anchor' || kind === 'ambiguous-anchor') {
    const { href, label } = fallback;
    const link = isAction || !label.trim() ? 'Links' : `“${shortLabel(label)}” links`;
    const issue = kind === 'relative-action' ? 'only works on the website'
      : `${kind === 'broken-anchor' ? 'has no target' : 'matches multiple anchors'} in this email`;
    return `${link} to ${href}, which ${issue}. Sent as plain text.`;
  }
  if (kind === 'relative-image') {
    const { href, label } = fallback;
    const name = label.trim() ? `Image “${shortLabel(label)}”` : 'An image';
    return `${name} is at ${href}, which only works on the website, so it won’t load in the email. ` +
      'Give the image a full web address to show it.';
  }
  if (fallback.kind === 'image-no-alt') {
    return `${missingAltText(fallback.label.trim())}, so it is left out of the email. Add alt text to send it.`;
  }
  if (fallback.kind === 'duplicate-anchor') {
    return `Anchor “${fallback.slug}” is shared by several blocks, so it is left out of the email.`;
  }
  return FALLBACK_COPY[fallback.kind];
}
