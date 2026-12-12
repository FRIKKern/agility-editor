import { formHref, formWords } from '../model/form-words.js';
import { escape } from './mail-markup.js';

/** The page prompt shared by HTML and plain-text email. */
export const FORM_NOTE = 'Open the page to see this form.';

const absolute = (/** @type {string} */ url) => (
  /^https?:/i.test(url) && !/\p{Bidi_Control}/u.test(url) ? url : ''
);

/** Existing drafts may specify the public destination on the form. @param {unknown} pageUrl
 * @param {string} href
 */
const formPage = (pageUrl, href) => absolute(formHref(pageUrl)) || absolute(href);
/** @param {string} tag @param {string} text */
const element = (tag, text) => `<${tag} dir="auto">${escape(text)}</${tag}>`;

/**
 * The words and public destination of a form in the two parts of an email.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function mailFormWords(content, pageUrl) {
  const form = /** @type {NonNullable<ReturnType<typeof formWords>>} */ (formWords({ ...content, type: 'form' }));
  const fields = form.fields.map(({ label, value }) => `${label}${/[?:]$/.test(label) ? '' : ':'} ${value}`);
  return { title: form.title, intro: form.intro, fields, href: formPage(pageUrl, form.href) };
}

/** @param {Record<string, unknown>} content @param {unknown} [pageUrl] */
export function mailForm(content, pageUrl) {
  const { title, intro, fields, href } = mailFormWords(content, pageUrl);
  return (title ? element('h3', title) : '') + (intro ? element('p', intro) : '')
    + fields.map((line) => element('p', line)).join('')
    + (href ? `<a href="${escape(href)}" dir="auto">${FORM_NOTE}</a>` : element('p', FORM_NOTE));
}

/**
 * The Email difference uses the same destination check as the markup.
 * @param {Record<string, unknown>} content @param {unknown} [pageUrl]
 */
export function formSummaryNote(content, pageUrl) {
  const form = formWords({ ...content, type: 'form' });
  return formPage(pageUrl, form.href)
    ? 'The form is shown as a summary with a link to the page.'
    : 'The form is left out of the email. Readers need to open the page to see it.';
}
