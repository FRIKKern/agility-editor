import { formHref, formWords } from '../model/form-words.js';
import { escape } from './mail-markup.js';

/** What a form says in mail when it has no page to link to. */
export const FORM_NOTE = 'Open the page to fill in this form.';

const absolute = (/** @type {string} */ url) => (
  /^https?:/i.test(url) && !/\p{Bidi_Control}/u.test(url) ? url : ''
);

/** Existing drafts may specify the public destination on the form. @param {unknown} pageUrl
 * @param {string} href
 */
const formPage = (pageUrl, href) => absolute(formHref(pageUrl)) || absolute(href);
/** @param {string} tag @param {string} text */
const element = (tag, text) => `<${tag}>${escape(text)}</${tag}>`;

/**
 * The mail markup for a form node's content: headings, paragraphs and at most one link, all in the mail grammar.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function mailForm(content, pageUrl) {
  const form = /** @type {NonNullable<ReturnType<typeof formWords>>} */ (formWords({ ...content, type: 'form' }));
  const href = formPage(pageUrl, form.href);
  return (form.title ? element('h3', form.title) : '') + (form.intro ? element('p', form.intro) : '')
    + form.fields.map(({ label, value }) => element('p', `${label}${/[?:]$/.test(label) ? '' : ':'} ${value}`)).join('')
    + (href ? `<a href="${escape(href)}">${FORM_NOTE}</a>` : element('p', FORM_NOTE));
}

/**
 * The Email difference uses the same destination check as the markup.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function formSummaryNote(content, pageUrl) {
  const form = formWords({ ...content, type: 'form' });
  return formPage(pageUrl, form.href)
    ? 'The form is shown as a summary with a link to the page.'
    : 'The form is left out of the email. Readers need to open the page to fill it in.';
}
