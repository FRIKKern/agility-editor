// What an inbox shows before the email is opened: the subject over the preview text (the preheader). An author may
// set either on the section (`subject`, `preheader`; a `{{ doc.fields.path }}` template works in both). Otherwise the
// subject is the page's main heading and the preview text is the first prose after it (mail-preview.js), cut at a
// sentence or a word: never a heading, a link label, a caption or a template's starter words.
import { planMailEnvelope } from '../ops/mail-envelope.js';
import { isPageTopLink, mailPageTopSectionId } from '../ops/mail-render.js';
import { starterNotes } from './starter-words.js';

/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {{ text: string, source: 'explicit' | 'body' | 'heading' | 'none' }} Copy */

/** The envelope's hard preheader cap; a longer lead is cut below it. */
export const PREVIEW_LIMIT = 140;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const SENTENCES = new Intl.Segmenter('und', { granularity: 'sentence' });
const WORDS = new Intl.Segmenter('und', { granularity: 'word' });
const LINKS = new Set(['action', 'button', 'link']);

/** @param {string} text */
const length = (text) => [...GRAPHEMES.segment(text)].length;

/**
 * Whole sentences that fit in `limit` graphemes; when the first does not fit, whole words and an ellipsis.
 * @param {string} text @param {number} [limit]
 */
export function cutPreview(text, limit = PREVIEW_LIMIT) {
  if (length(text) <= limit) return text;
  let kept = '';
  for (const { segment } of SENTENCES.segment(text)) {
    if (length((kept + segment).trimEnd()) > limit) break;
    kept += segment;
  }
  if (kept.trim()) return kept.trim();
  let words = '';
  for (const { segment, index } of WORDS.segment(text)) {
    const next = text.slice(0, index + segment.length);
    if (length(next.trimEnd()) >= limit) break;
    words = next;
  }
  const cut = words.replace(/[\s\p{P}]+$/u, '') || [...GRAPHEMES.segment(text)].slice(0, limit - 1)
    .map(({ segment }) => segment).join('');
  return `${cut}…`;
}

/** @param {MailNode} node */
const asBlock = ({ id, sourceType, content }) => ({ ...content, id, type: sourceType });

/** Whether the node's words are still its template's starter words, which no reader should get as a preview.
 * @param {MailNode} node @param {BindingContext} [context] */
export function startsAsTemplate(node, context) {
  return starterNotes([asBlock(node)], context?.doc, context?.schema?.fields).some(({ words }) => words);
}

/**
 * The email's envelope as it would be sent (mail-envelope.js): the subject and preheader, the hidden preheader
 * element that opens the HTML, warnings for a subject a phone cuts short, and the text/plain part, which leads with
 * the preheader and leaves out what the HTML leaves out (a link to the page top). Authored copy is a template; copy
 * read from the page is taken as words. The sender adds From.
 * @param {{ mail: { id: string, chunks: { nodes: MailNode[] }[], sectionData?: { pageUrl?: unknown } },
 *   subject: Copy, preheader: Copy }} inbox
 * @param {BindingContext} [context]
 */
export function planInbox({ mail, subject, preheader }, context) {
  const nodes = mail.chunks.flatMap((chunk) => chunk.nodes);
  const top = mailPageTopSectionId(nodes, mail.id);
  const blocks = nodes.filter(({ sourceType, content }) => !LINKS.has(sourceType) || !isPageTopLink(content.href, top))
    .map(asBlock);
  /** @param {Copy} copy */
  const copy = ({ text, source }) => source === 'explicit' ? text : { text };
  const fieldTitles = context?.schema?.fields;
  const pageUrl = mail.sectionData?.pageUrl;
  return planMailEnvelope({ blocks, fields: context?.doc ?? {}, ...(typeof pageUrl === 'string' && { pageUrl }) },
    { subject: copy(subject), preheader: copy(preheader), ...(fieldTitles && { fieldTitles }) });
}
