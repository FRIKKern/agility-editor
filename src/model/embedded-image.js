// What an image saved inside the page (a data: URL) is, in a few words: its kind and, when its first bytes say, its
// size in pixels. The inspector shows these words in place of the URL, which can run to megabytes; the stored source
// stays as it is.

const DATA = /^data:image\/([a-z\d.+-]+)((?:;[^,;]*)*),/i;
/** @type {Record<string, string>} */
const KINDS = { png: 'PNG', jpeg: 'JPEG', jpg: 'JPEG', gif: 'GIF', webp: 'WebP', avif: 'AVIF', 'svg+xml': 'SVG' };

/** The first `count` bytes of base64 `text`, or null when they are not there. @param {string} text */
function leadBytes(text, count) {
  const chars = Math.ceil(count / 3) * 4;
  if (text.length < chars) return null;
  try {
    return Uint8Array.from(atob(text.slice(0, chars)), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Width × height from a PNG header or a GIF screen descriptor, or ''. @param {string} kind @param {string} body */
function pixelSize(kind, body) {
  const bytes = leadBytes(body, kind === 'PNG' ? 24 : 10);
  if (!bytes) return '';
  const view = new DataView(bytes.buffer);
  const png = kind === 'PNG' && view.getUint32(12) === 0x49484452;
  const gif = kind === 'GIF' && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  if (!png && !gif) return '';
  const [w, h] = png ? [view.getUint32(16), view.getUint32(20)] : [view.getUint16(6, true), view.getUint16(8, true)];
  return w > 0 && h > 0 ? `${w} × ${h}` : '';
}

/**
 * "Embedded image (PNG, 48 × 32)" for an image saved in the page, or '' for any other source.
 * @param {unknown} src
 */
export function embeddedImageWords(src) {
  if (typeof src !== 'string') return '';
  const text = src.trim(), match = DATA.exec(text);
  if (!match) return '';
  const kind = KINDS[match[1].toLowerCase()] ?? match[1].toUpperCase();
  const base64 = /;base64$/i.test(match[2]);
  const size = base64 ? pixelSize(kind, text.slice(match[0].length)) : '';
  return `Embedded image (${size ? `${kind}, ${size}` : kind})`;
}
