// What an image saved inside the page (a data: URL) is, in a few words: its kind and, when its first bytes say, its
// size in pixels. The inspector shows these words in place of the URL, which can run to megabytes; the stored source
// stays as it is.
// A kind is looked up among KINDS' own names only, so 'constructor' or a name a page plants on Object.prototype is
// never a kind's words. No member a page could replace on a prototype or the global object is leaned on: every
// built-in is taken once, at load, and the header bytes are read by index from the decoded text, with no iterator,
// typed array, DataView or destructuring. Pure: the words for any string, '' for anything else; it never throws.

const DATA = /^data:image\/([a-z\d.+-]+)((?:;[^,;]*)*),/i;
const BASE64 = /;base64$/i;

const apply = Reflect.apply;
const hasOwn = Object.hasOwn;
const exec = RegExp.prototype.exec;
const trim = String.prototype.trim;
const slice = String.prototype.slice;
const lower = String.prototype.toLowerCase;
const upper = String.prototype.toUpperCase;
const charCodeAt = String.prototype.charCodeAt;
const decode = typeof atob === 'function' ? atob : null;

/** A null prototype, so a name Object.prototype holds or a page plants there is never a kind.
 * @type {Record<string, string>} */
const KINDS = Object.freeze(Object.assign(Object.create(null), {
  png: 'PNG', jpeg: 'JPEG', jpg: 'JPEG', gif: 'GIF', webp: 'WebP', avif: 'AVIF', 'svg+xml': 'SVG',
}));

// Base64 characters that hold a PNG's first 24 bytes (signature, IHDR length and type, width, height) and a GIF's 10.
const PNG_CHARS = 32;
const GIF_CHARS = 16;

/** The first bytes of base64 `text` as a binary string, or null when they are not there or do not decode.
 * @param {string} text @param {number} chars @returns {string | null} */
function leadBytes(text, chars) {
  if (decode === null || text.length < chars) return null;
  try {
    const bytes = decode(apply(slice, text, [0, chars]));
    return typeof bytes === 'string' ? bytes : null;
  } catch {
    return null;
  }
}

/** The byte at `at`, or -1 past the end. @param {string} bytes @param {number} at */
const byte = (bytes, at) => at < bytes.length ? apply(charCodeAt, bytes, [at]) : -1;

/** A big-endian 32-bit number at `at`. @param {string} bytes @param {number} at */
const uint32 = (bytes, at) =>
  byte(bytes, at) * 16777216 + byte(bytes, at + 1) * 65536 + byte(bytes, at + 2) * 256 + byte(bytes, at + 3);

/** A little-endian 16-bit number at `at`. @param {string} bytes @param {number} at */
const uint16 = (bytes, at) => byte(bytes, at) + byte(bytes, at + 1) * 256;

/** Width × height from a PNG header or a GIF screen descriptor, or ''. @param {string} kind @param {string} body */
function pixelSize(kind, body) {
  const png = kind === 'PNG';
  if (!png && kind !== 'GIF') return '';
  const bytes = leadBytes(body, png ? PNG_CHARS : GIF_CHARS);
  if (bytes === null || bytes.length < (png ? 24 : 10)) return '';
  let w = 0, h = 0;
  if (png) {
    // 'IHDR', the type of a PNG's first chunk.
    if (uint32(bytes, 12) !== 0x49484452) return '';
    w = uint32(bytes, 16);
    h = uint32(bytes, 20);
  } else {
    if (byte(bytes, 0) !== 0x47 || byte(bytes, 1) !== 0x49 || byte(bytes, 2) !== 0x46) return '';
    w = uint16(bytes, 6);
    h = uint16(bytes, 8);
  }
  return w > 0 && h > 0 ? w + ' × ' + h : '';
}

/**
 * "Embedded image (PNG, 48 × 32)" for an image saved in the page, or '' for any other source.
 * @param {unknown} src
 */
export function embeddedImageWords(src) {
  if (typeof src !== 'string') return '';
  const text = apply(trim, src, []);
  /** @type {RegExpExecArray | null} */
  const match = apply(exec, DATA, [text]);
  if (match === null) return '';
  const head = match[0], name = match[1], params = match[2];
  const key = apply(lower, name, []);
  const kind = hasOwn(KINDS, key) ? KINDS[key] : apply(upper, name, []);
  const base64 = apply(exec, BASE64, [params]) !== null;
  const size = base64 ? pixelSize(kind, apply(slice, text, [head.length])) : '';
  return 'Embedded image (' + (size ? kind + ', ' + size : kind) + ')';
}
