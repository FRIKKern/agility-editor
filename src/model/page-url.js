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

/** Return an action href as saved, or '' when Web and Terminal must refuse it. @param {unknown} href */
export function safeActionUrl(href) {
  if (typeof href !== 'string' || /[\s\\\p{Cc}]/u.test(href)) return '';
  if (/^(?:#|\/(?!\/))/.test(href)) return href;
  return /^https?:\/\/[^/]/i.test(href) && URL.canParse(href) ? href : '';
}

/** Why an Action has no usable destination. @param {unknown} href */
export function actionUrlIssue(href) {
  if (safeActionUrl(href)) return '';
  return typeof href === 'string' && href.trim() ? 'invalid' : 'missing';
}
