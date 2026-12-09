// A form in an email (decision 0008, Stage 1). Mail cannot run a form, so its row is a readable summary in the
// Tier-1 grammar, never an <input>: the form's title and intro, one line per question (`label: value`, a dash when
// nothing is filled in), then a link to the published page when the form names an absolute http(s) destination,
// else a sentence asking the reader to open the page. A relative or unsafe destination is never linked: an inbox has
// no page to resolve it against, so it would be a broken link.
import { FORM_NAME, formName, formWords } from '../model/form-words.js';
import { escape } from './mail-markup.js';

/** What a form says in mail when it has no page to link to. */
export const FORM_NOTE = 'Open the page to fill in this form.';

/** @param {string} url */
const absolute = (url) => (
  !/\p{Bidi_Control}/u.test(url) && /^https?:\/\/[^/]/i.test(url) && URL.canParse(url) ? url : ''
);
/** @param {string} tag @param {string} text */
const element = (tag, text) => `<${tag}>${escape(text)}</${tag}>`;

/**
 * The mail markup for a form node's content: headings, paragraphs and at most one link, all in the mail grammar.
 * @param {Record<string, unknown>} content
 */
export function mailForm(content) {
  const form = /** @type {NonNullable<ReturnType<typeof formWords>>} */ (formWords({ ...content, type: 'form' }));
  const href = absolute(form.href);
  return (form.title ? element('h3', form.title) : '') + (form.intro ? element('p', form.intro) : '')
    + form.fields.map(({ label, value }) => element('p', `${label}${/[?:]$/.test(label) ? '' : ':'} ${value}`)).join('')
    + (href ? `<a href="${escape(href)}">${escape(`${form.submit} on the page →`)}</a>` : element('p', FORM_NOTE));
}

/**
 * The Email check row for a form node, named as the canvas names the block: Email shows a summary, not the form.
 * @param {Record<string, unknown>} content
 */
export function formSummaryNote(content) {
  const name = formName({ ...content, type: 'form' });
  return `${name === FORM_NAME ? 'Form' : `Form “${name}”`} shown as a summary — open the page to fill it in.`;
}
