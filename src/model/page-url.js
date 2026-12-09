// The one URL rule the canvas and the live page share, so an image either shows on both or on neither.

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
