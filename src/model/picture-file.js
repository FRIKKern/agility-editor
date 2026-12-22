// What a picture file holds, read from its bytes: its real kind (a name or a stated type can be wrong), whether it
// moves, whether the browser must draw it again before it is stored, and the same file without what a camera or a
// program wrote beside the picture: place, time, camera, thumbnail, comments. Only the parts a browser needs to show
// the picture are kept, so a part nobody thought of is left out, not let through. The picture's own data is copied
// byte for byte. Pure, and it never throws: bytes it cannot follow to the end must be drawn again.

/** @typedef {{ type: string, moving: boolean, redraw: boolean, held: boolean, clean: Uint8Array }} Picture
 * `held`: a moving picture with data beside it that cannot be taken out here. */
/** @typedef {[number, number]} Part from and to, in bytes */
/** @typedef {{ parts: Part[], moving?: boolean, redraw?: boolean, held?: boolean }} Read */

const JPEG_PROFILE = 'ICC_PROFILE\0', EXIF = 'Exif\0\0';
const PNG_SIGN = '\x89PNG\r\n\x1a\n';
// What decides a PNG's pixels, colours, size and movement. Left out: eXIf, tEXt, zTXt, iTXt, tIME and any other.
const PNG_KEPT = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT',
  'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);
const WEBP_KEPT = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
const GIF_LOOPS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0']);

/** @param {Uint8Array} bytes @param {number} at @param {number} length */
function words(bytes, at, length) {
  let text = '';
  for (let i = at; i < at + length && i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return text;
}

/** @param {Uint8Array} b @param {number} at */
const big16 = (b, at) => b[at] << 8 | b[at + 1];
/** @param {Uint8Array} b @param {number} at */
const big32 = (b, at) => (b[at] << 24 | b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3]) >>> 0;
/** @param {Uint8Array} b @param {number} at */
const little32 = (b, at) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;

/** Whether an Exif part turns or mirrors the picture. Leaving the part out then would leave the picture on its side.
 * @param {Uint8Array} b @param {number} at where its TIFF header starts @param {number} end */
function turned(b, at, end) {
  const little = b[at] === 0x49;
  const short = (/** @type {number} */ i) => little ? b[i] | b[i + 1] << 8 : big16(b, i);
  const list = at + (little ? little32(b, at + 4) : big32(b, at + 4));
  if (list + 2 > end) return false;
  for (let i = 0, count = short(list); i < count; i++) {
    const entry = list + 2 + i * 12;
    if (entry + 12 > end) return false;
    if (short(entry) === 0x0112) return short(entry + 8) !== 1;
  }
  return false;
}

/** Where a JPEG's scan data ends: at the next marker that is neither a stuffed byte nor a restart.
 * @param {Uint8Array} b @param {number} from */
function scanEnd(b, from) {
  for (let at = b.indexOf(0xff, from); at >= 0 && at + 1 < b.length; at = b.indexOf(0xff, at + 1)) {
    const next = b[at + 1];
    if (next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) return at;
  }
  return -1;
}

/** @param {Uint8Array} b @returns {Read | null} */
function readJpeg(b) {
  /** @type {Part[]} */ const parts = [[0, 2]];
  let at = 2, redraw = false;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    const mark = b[at + 1];
    if (mark === 0xff) { at++; continue; }
    // The end of the picture. A phone may add a second picture, a short film or a place after it: left out.
    if (mark === 0xd9) return { parts: [...parts, [at, at + 2]], redraw };
    let end = at + 2 + big16(b, at + 2);
    if (end > b.length) return null;
    const app = mark >= 0xe0 && mark <= 0xef;
    if (mark === 0xe1 && words(b, at + 4, 6) === EXIF) redraw ||= turned(b, at + 10, end);
    const kept = !app && mark !== 0xfe || mark === 0xe0 || mark === 0xee
      || mark === 0xe2 && words(b, at + 4, 12) === JPEG_PROFILE;
    if (mark === 0xda && (end = scanEnd(b, end)) < 0) return null;
    if (kept) parts.push([at, end]);
    at = end;
  }
  return b[at] === 0xff && b[at + 1] === 0xd9 ? { parts: [...parts, [at, at + 2]], redraw } : null;
}

/** @param {Uint8Array} b @returns {Read | null} */
function readPng(b) {
  /** @type {Part[]} */ const parts = [[0, 8]];
  let moving = false, redraw = false;
  for (let at = 8; at + 12 <= b.length;) {
    const end = at + 12 + big32(b, at), name = words(b, at + 4, 4);
    if (end > b.length) return null;
    if (PNG_KEPT.has(name)) parts.push([at, end]);
    moving ||= name === 'acTL';
    redraw ||= name === 'eXIf';
    if (name === 'IEND') return { parts, moving, redraw };
    at = end;
  }
  return null;
}

/** @param {Uint8Array} b @returns {Read | null} */
function readWebp(b) {
  /** @type {Part[]} */ const parts = [[0, 12]];
  let moving = false, redraw = false, at = 12;
  while (at + 8 <= b.length) {
    const size = little32(b, at + 4), end = at + 8 + size + (size & 1), name = words(b, at, 4);
    if (at + 8 + size > b.length) return null;
    if (WEBP_KEPT.has(name)) parts.push([at, Math.min(end, b.length)]);
    moving ||= name === 'ANIM';
    redraw ||= name === 'EXIF';
    at = end;
  }
  return parts.length > 1 ? { parts, moving, redraw } : null;
}

/** A GIF's data blocks from `at`: where they end, or -1. @param {Uint8Array} b @param {number} at */
function blocksEnd(b, at) {
  while (at < b.length && b[at]) at += b[at] + 1;
  return at < b.length ? at + 1 : -1;
}

/** @param {number} flags */
const paletteBytes = (flags) => flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0;

/** @param {Uint8Array} b @returns {Read | null} */
function readGif(b) {
  let at = 13 + paletteBytes(b[10]), frames = 0;
  /** @type {Part[]} */ const parts = [[0, at]];
  while (at < b.length) {
    const from = at;
    if (b[at] === 0x3b) return { parts: [...parts, [at, at + 1]], moving: frames > 1 };
    let kept = true;
    if (b[at] === 0x2c) {
      frames++;
      at = blocksEnd(b, at + 11 + paletteBytes(b[at + 9]));
    } else if (b[at] === 0x21) {
      kept = b[at + 1] === 0xf9 || b[at + 1] === 0x01 || b[at + 1] === 0xff && GIF_LOOPS.has(words(b, at + 3, 11));
      at = blocksEnd(b, at + 2);
    } else return null;
    if (at < 0) return null;
    if (kept) parts.push([from, at]);
  }
  return null;
}

/** Whether `text` stands anywhere in the bytes. @param {Uint8Array} b @param {string} text */
function holds(b, text) {
  const first = text.charCodeAt(0);
  for (let at = b.indexOf(first); at >= 0; at = b.indexOf(first, at + 1)) {
    if (words(b, at, text.length) === text) return true;
  }
  return false;
}

/** An AVIF keeps its parts by position, so none can be cut out: a still one with data beside it is drawn again.
 * @param {Uint8Array} b @returns {Read} */
function readAvif(b) {
  const brands = words(b, 8, Math.min(big32(b, 0), 256) - 8), moving = brands.includes('avis');
  const beside = holds(b, 'Exif') || holds(b, 'rdf+xml');
  return { parts: [[0, b.length]], moving, redraw: beside && !moving, held: beside && moving };
}

/** @param {Uint8Array} b @returns {[string, (b: Uint8Array) => Read | null] | null} */
function kindOf(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', readJpeg];
  if (words(b, 0, 8) === PNG_SIGN) return ['image/png', readPng];
  if (/^GIF8[79]a/.test(words(b, 0, 6))) return ['image/gif', readGif];
  if (words(b, 0, 4) === 'RIFF' && words(b, 8, 4) === 'WEBP') return ['image/webp', readWebp];
  return /^ftyp(?:avif|avis|mif1|msf1)/.test(words(b, 4, 8)) ? ['image/avif', readAvif] : null;
}

/** The parts as one file. A WebP's own length and its list of parts follow what is left.
 * @param {Uint8Array} b @param {Part[]} parts @param {string} type */
function join(b, parts, type) {
  const clean = new Uint8Array(parts.reduce((sum, [from, to]) => sum + to - from, 0));
  let at = 0;
  for (const [from, to] of parts) {
    clean.set(b.subarray(from, to), at);
    at += to - from;
  }
  if (type === 'image/webp') {
    new DataView(clean.buffer).setUint32(4, clean.length - 8, true);
    if (words(clean, 12, 4) === 'VP8X') clean[20] &= ~0x0c; // no Exif and no XMP
  }
  return clean;
}

/** What the file holds, or null when it is none of the five kinds a page shows.
 * @param {Uint8Array} bytes @returns {Picture | null} */
export function readPicture(bytes) {
  const kind = kindOf(bytes);
  if (!kind) return null;
  const [type, read] = kind, found = read(bytes);
  if (!found) return { type, moving: false, redraw: true, held: false, clean: bytes };
  const { parts, moving = false, redraw = false, held = false } = found;
  return { type, moving, redraw, held, clean: join(bytes, parts, type) };
}

/** A short mark of the bytes, to know a file chosen twice. @param {Uint8Array} bytes */
export function pictureMark(bytes) {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 0x01000193);
    b = Math.imul(b + bytes[i] ^ a >>> 13, 0x5bd1e995);
  }
  return `${bytes.length}-${a >>> 0}-${b >>> 0}`;
}
