// URL rules shared by renderers for page assets and action destinations. Every built-in a rule uses is taken at module
// load (RegExp exec, String trim, URL.canParse and the error a missing URL throws), so a page that later replaces a
// RegExp or String member, URL or URL.canParse cannot make a hostile link pass or a safe one fail. A value that is not
// a string is refused before any is used, so no proxy trap, valueOf or toString ever runs.

const apply = Reflect.apply, exec = RegExp.prototype.exec, trimText = String.prototype.trim;
const describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, GLOBAL = globalThis;
const SavedReferenceError = ReferenceError;
// The embed packager loads the bundle in a sandbox with no URL; there, nothing is taken and canParseHttp falls back.
const SavedURL = typeof URL === 'function' ? URL : undefined;
const savedCanParse = SavedURL === undefined ? undefined : SavedURL.canParse;

/** @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** URL.canParse as it was at load; with no URL then, the ReferenceError a missing URL throws.
 * @param {string} url @param {string} [base] */
function canParse(url, base) {
  if (typeof savedCanParse !== 'function') throw new SavedReferenceError('URL is not defined');
  return apply(savedCanParse, SavedURL, base === undefined ? [url] : [url, base]) === true;
}

const IMAGE_DATA = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=]+$/i;
const PAGE_START = /^(?:#|\/(?!\/)|https?:\/\/)/i;
const PAGE_UNSAFE = /[\\\x00-\x1f\x7f]/;

/**
 * `value` trimmed when the page may load it: a same-page `#` or root-relative `/` path, or HTTP(S). With `image`,
 * a base64 PNG, JPEG, GIF, WebP or AVIF data URL also passes. Anything else (protocol-relative, a bare relative
 * path, SVG data, other schemes, backslashes or control characters) is ''.
 * @param {unknown} value @param {boolean} [image] @returns {string}
 */
export function safePageUrl(value, image = false) {
  if (typeof value !== 'string') return '';
  /** @type {string} */ const url = apply(trimText, value, []);
  if (image && matches(IMAGE_DATA, url)) return url;
  if (!matches(PAGE_START, url) || matches(PAGE_UNSAFE, url)) return '';
  return canParse(url, 'https://example.invalid') ? url : '';
}

// Spaces, quotes, brackets, controls and encoded controls never pass, so a link cannot add a mail header.
const HOSTILE = /[\s\\<>\x22\x27`\p{Cc}\p{Cf}\p{Cs}]|%(?:[01][\da-f]|7f)/iu;
const MAILBOX = String.raw`[\p{L}\p{N}.!#$%&*+/=^_{|}~-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`;
// RFC 6068 fields a reader expects. Others, such as `attach` or `from`, are refused.
const FIELD = '(?:subject|body|cc|bcc)=[^&#]*';
const MAILTO = new RegExp(`^mailto:${MAILBOX}(?:,${MAILBOX})*(?:\\?${FIELD}(?:&${FIELD})*)?$`, 'iu');
const TEL = /^tel:/i, TEL_CHARS = /^tel:\+?[\d().-]+$/i, THREE_DIGITS = /(?:\d\D*){3}/;

/**
 * A `mailto:` link with at least one address, or a `tel:` link with at least three digits, else ''.
 * @param {unknown} href @returns {string}
 */
export function safeContactUrl(href) {
  if (typeof href !== 'string' || matches(HOSTILE, href)) return '';
  if (matches(TEL, href)) return matches(TEL_CHARS, href) && matches(THREE_DIGITS, href) ? href : '';
  return matches(MAILTO, href) && canParse(href) ? href : '';
}

/** An HTTP(S) page address, which a path can start from, else ''. @param {unknown} url */
export const webBase = (url) => typeof url === 'string' && matches(/^[\x00-\x20]*https?:/i, url) ? url : '';

const CONTACT = /^(?:mailto|tel):/i;

/** @param {unknown} href */
export const isContactUrl = (href) => typeof href === 'string' && matches(CONTACT, href);

const ACTION_UNSAFE = /[\s\\\p{Cc}]/u, ON_PAGE = /^(?:#|\/(?!\/))/, WEB = /^https?:\/\/[^/]/i;

/** Return an action href as saved, or '' when Web and Terminal must refuse it. @param {unknown} href */
export function safeActionUrl(href) {
  if (typeof href !== 'string' || matches(ACTION_UNSAFE, href)) return '';
  if (matches(ON_PAGE, href)) return href;
  if (isContactUrl(href)) return safeContactUrl(href);
  return matches(WEB, href) && canParse(href) ? href : '';
}

/** Why an Action has no usable destination. @param {unknown} href */
export function actionUrlIssue(href) {
  if (safeActionUrl(href)) return '';
  return typeof href === 'string' && apply(trimText, href, []) ? 'invalid' : 'missing';
}

// Without URL (the embed packager loads the bundle in a sandbox with none), an HTTP(S) link passes only when its host
// is plain dotted names: each label starts with a letter (no IP address) and none is punycode (xn--), no user info,
// port or brackets. URL.canParse accepts every such link (page-url.test.mjs), so the fallback is never looser.
const PLAIN_HTTP = /^https?:\/\/(?!xn--)[a-z][a-z\d-]*(?:\.(?!xn--)[a-z][a-z\d-]*)*(?:[/?#]|$)/i;

/** Whether the global URL is still there as plain data, read without running a getter a page may have put there. */
function hasURL() {
  try {
    const entry = describe(GLOBAL, 'URL');
    return entry !== undefined && hasOwn(entry, 'value') && typeof entry.value === 'function';
  } catch {
    return false;
  }
}

/** True when an HTTP(S) `value` parses as a URL; where URL is missing, the stricter PLAIN_HTTP decides. URL decides
 * only through what was taken at load: a page that removes or hides URL later gets the stricter rule, never a looser
 * one. A value that is not a string is no link. @param {string} value */
export const canParseHttp = (value) => typeof value === 'string'
  && (typeof savedCanParse === 'function' && hasURL() ? canParse(value) : matches(PLAIN_HTTP, value));

const { slice, toLowerCase: lower, charCodeAt: codeAt } = String.prototype;

// `www.` goes only from a web host: before an @ it is part of a mailbox or a user name, and a mail link has no host.
const UNSAID = /^(?:(?:mailto|tel):|(?:https?:\/\/)?(?:www\.(?![^/?#]*@))?)/i;
/** Where a link goes, as it is read out: without its scheme, a web host's `www.` or a closing slash.
 * @param {string} href */
export function saidAddress(href) {
  const full = apply(trimText, href, []), lead = apply(exec, UNSAID, [full]);
  return apply(slice, full, [lead ? lead[0].length : 0, matches(/\/$/, full) ? -1 : undefined]);
}

// Fold only hosts, preserving path, query, fragment and each mailbox's local part.
/** Whether paper can omit the address. @param {string} words @param {string} href */
export function wordsAreAddress(words, href) {
  if (typeof href !== 'string' || !href) return false;
  const mail = matches(/^mailto:/i, apply(trimText, href, []));
  const parts = mail ? /^(?:mailto:)?([^@?,]+@)([^,?#]+)(,?)/i
    : /^(?:https?:\/\/)?(?:www\.(?![^/?#]*@))?((?:[^/?#]*@)?)([^/?#]*)/i;
  function key(/** @type {string} */ value) {
    let rest = apply(trimText, typeof value === 'string' ? value : '', []), out = '';
    if (matches(TEL, rest)) return apply(slice, rest, [4]);
    if (!mail && matches(/\/$/, rest)) rest = apply(slice, rest, [0, -1]);
    while (rest) {
      const part = apply(exec, parts, [rest]);
      if (!part) break;
      out += part[1] + apply(lower, part[2], []);
      rest = apply(slice, rest, [part[0].length]);
      if (!mail || !part[3]) break;
      out += ',';
    }
    return out + rest;
  }
  return key(words) === key(href);
}

/** `value` less its first of `prefixes`, any ASCII case. @param {string} value @param {string[]} prefixes */
export function unprefixed(value, prefixes) {
  next: for (let i = 0; i < prefixes.length; i += 1) {
    const prefix = prefixes[i];
    for (let at = 0; at < prefix.length; at += 1) {
      const code = apply(codeAt, value, [at]);
      if ((code >= 65 && code <= 90 ? code + 32 : code) !== apply(codeAt, prefix, [at])) continue next;
    }
    return apply(slice, value, [prefix.length]);
  }
  return value;
}
