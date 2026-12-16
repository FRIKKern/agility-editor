// URL rules shared by renderers for page assets and action destinations.

/**
 * `value` trimmed when the page may load it: a same-page `#` or root-relative `/` path, or HTTP(S). With `image`,
 * a base64 PNG, JPEG, GIF, WebP or AVIF data URL also passes. Anything else (protocol-relative, a bare relative
 * path, SVG data, other schemes, backslashes or control characters) is ''.
 * @param {unknown} value @param {boolean} [image] @returns {string}
 */
export function safePageUrl(value, image = false) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (image && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=]+$/i.test(url)) return url;
  if (!/^(?:#|\/(?!\/)|https?:\/\/)/i.test(url) || /[\\\x00-\x1f\x7f]/.test(url)) return '';
  return URL.canParse(url, 'https://example.invalid') ? url : '';
}

// Spaces, quotes, brackets, controls and encoded controls never pass, so a link cannot add a mail header.
const HOSTILE = /[\s\\<>\x22\x27`\p{Cc}\p{Cf}\p{Cs}]|%(?:[01][\da-f]|7f)/iu;
const MAILBOX = String.raw`[\p{L}\p{N}.!#$%&*+/=^_{|}~-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`;
// RFC 6068 fields a reader expects. Others, such as `attach` or `from`, are refused.
const FIELD = '(?:subject|body|cc|bcc)=[^&#]*';
const MAILTO = new RegExp(`^mailto:${MAILBOX}(?:,${MAILBOX})*(?:\\?${FIELD}(?:&${FIELD})*)?$`, 'iu');

/**
 * A `mailto:` link with at least one address, or a `tel:` link with at least three digits, else ''.
 * @param {unknown} href @returns {string}
 */
export function safeContactUrl(href) {
  if (typeof href !== 'string' || HOSTILE.test(href)) return '';
  if (/^tel:/i.test(href)) return /^tel:\+?[\d().-]+$/i.test(href) && /(?:\d\D*){3}/.test(href) ? href : '';
  return MAILTO.test(href) && URL.canParse(href) ? href : '';
}

/** @param {unknown} href */
export const isContactUrl = (href) => typeof href === 'string' && /^(?:mailto|tel):/i.test(href);

/** Return an action href as saved, or '' when Web and Terminal must refuse it. @param {unknown} href */
export function safeActionUrl(href) {
  if (typeof href !== 'string' || /[\s\\\p{Cc}]/u.test(href)) return '';
  if (/^(?:#|\/(?!\/))/.test(href)) return href;
  if (isContactUrl(href)) return safeContactUrl(href);
  return /^https?:\/\/[^/]/i.test(href) && URL.canParse(href) ? href : '';
}

/** Why an Action has no usable destination. @param {unknown} href */
export function actionUrlIssue(href) {
  if (safeActionUrl(href)) return '';
  return typeof href === 'string' && href.trim() ? 'invalid' : 'missing';
}

// Without URL (the embed packager loads the bundle in a sandbox with none), an HTTP(S) link passes only when its host
// is plain dotted names: each label starts with a letter (no IP address) and none is punycode (xn--), no user info,
// port or brackets. URL.canParse accepts every such link (page-url.test.mjs), so the fallback is never looser.
const PLAIN_HTTP = /^https?:\/\/(?!xn--)[a-z][a-z\d-]*(?:\.(?!xn--)[a-z][a-z\d-]*)*(?:[/?#]|$)/i;

/** True when an HTTP(S) `value` parses as a URL; where URL is missing, the stricter PLAIN_HTTP decides.
 * @param {string} value */
export const canParseHttp = (value) => typeof URL === 'function' ? URL.canParse(value) : PLAIN_HTTP.test(value);
