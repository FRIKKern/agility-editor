// What a chosen picture file holds, read from its bytes: its real kind, its size in pixels, whether it moves, and a
// copy that may be stored as it is. There is one rule for that copy: every part of it is one this file knows, needs to
// show the picture and has checked the length of. Parts that are not needed (place, time, camera, comments, a second
// picture) are left out. When a part can't be accounted for, or says that the picture is turned or has colours of its
// own, there is no copy: a still picture is then drawn again by the browser, which leaves nothing behind, and a moving
// one is refused, since drawing it would stop it. Pure, and it never throws.

import { big16, big32, little16, little24, little32, upright, words } from './picture-bytes.js';
import { isSrgb } from './srgb-profile.js';

/** @typedef {{ type: string, width: number, height: number, moving: boolean, clean: Uint8Array | null }} Picture
 * 0 × 0 when no size was found. */
/** @typedef {{ parts: [number, number][], width: number, height: number, moving: boolean, known: boolean }} Found */

const EXIF = 'Exif\0\0', PNG_SIGN = '\x89PNG\r\n\x1a\n', ANY = Infinity;
/** The PNG parts that are kept, and the most bytes each can hold. @type {Record<string, number>} */
const PNG_KEPT = { __proto__: null, IHDR: 13, PLTE: 768, IDAT: ANY, IEND: 0, tRNS: 256, gAMA: 4, cHRM: 32, sRGB: 1,
  sBIT: 4, bKGD: 6, pHYs: 9, acTL: 8, fcTL: 26, fdAT: ANY };
/** The same for WebP, and for one frame of a moving one. @type {Record<string, number>} */
const WEBP_KEPT = { __proto__: null, VP8X: 10, 'VP8 ': ANY, VP8L: ANY, ALPH: ANY, ANIM: 6, ANMF: ANY };
const FRAME_KEPT = new Set(['VP8 ', 'VP8L', 'ALPH']);
// A PNG with colours of its own. Its profile is packed, so it isn't read here: the browser carries the colours over.
const PNG_COLOURS = new Set(['iCCP', 'cICP']);
// The JPEG parts that draw the picture: its tables, frame, scan and restarts.
const JPEG_DRAWS = new Set([0xc4, 0xcc, 0xda, 0xdb, 0xdd]);

/** The largest size any part states counts. @param {Found} found @param {number} width @param {number} height */
function sized(found, width, height) {
  found.width = Math.max(found.width, width || 0);
  found.height = Math.max(found.height, height || 0);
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

/** @param {Uint8Array} b @param {Found} found @returns {boolean} whether it was followed to its end */
function readJpeg(b, found) {
  found.parts.push([0, 2]);
  for (let at = 2; at + 2 <= b.length;) {
    if (b[at] !== 0xff) return false;
    const mark = b[at + 1];
    if (mark === 0xff) { at++; continue; }
    // A phone may add a second picture, a short film or a place after the end: left out.
    if (mark === 0xd9) return Boolean(found.parts.push([at, at + 2]));
    const length = big16(b, at + 2);
    let end = at + 2 + length;
    if (length < 2 || end > b.length) return false;
    const frame = mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc;
    if (frame) sized(found, big16(b, at + 7), big16(b, at + 5));
    if (mark === 0xda && (end = scanEnd(b, end)) < 0) return false;
    // JFIF and Adobe parts are kept only at the exact length that has no room for a small picture or anything else.
    const jfif = mark === 0xe0 && length === 16 && words(b, at + 4, 5) === 'JFIF\0' && !b[at + 16] && !b[at + 17];
    const adobe = mark === 0xee && words(b, at + 4, 5) === 'Adobe';
    if (adobe && length !== 14) found.known = false;
    if (mark === 0xe1 && words(b, at + 4, 6) === EXIF && !upright(b, at + 10, end)) found.known = false;
    if (mark === 0xe2 && words(b, at + 4, 11) === 'ICC_PROFILE') {
      // One whole sRGB profile (part 1 of 1) says nothing new and is left out.
      if (b[at + 16] !== 1 || b[at + 17] !== 1 || !isSrgb(b, at + 18, end)) found.known = false;
    }
    if (frame || JPEG_DRAWS.has(mark) || jfif || adobe) found.parts.push([at, end]);
    else if (mark < 0xe0 || mark > 0xfe || (mark > 0xef && mark < 0xfe)) found.known = false;
    at = end;
  }
  return false;
}

/** @param {Uint8Array} b @param {Found} found */
function readPng(b, found) {
  found.parts.push([0, 8]);
  for (let at = 8; at + 12 <= b.length;) {
    const length = big32(b, at), end = at + 12 + length, name = words(b, at + 4, 4);
    if (at === 8 && name === 'IHDR') sized(found, big32(b, 16), big32(b, 20));
    found.moving ||= name === 'acTL' || name === 'fcTL';
    if (end > b.length) return false;
    if (name in PNG_KEPT) {
      if (length > PNG_KEPT[name]) found.known = false;
      found.parts.push([at, end]);
    } else if (PNG_COLOURS.has(name) || name[0] < 'a' || (name === 'eXIf' && !upright(b, at + 8, end - 4))) {
      found.known = false; // an unknown part in capitals is one the picture can't be drawn without
    }
    if (name === 'IEND') return true;
    at = end;
  }
  return false;
}

/** The size in a WebP picture's own first bytes. @param {Uint8Array} b @param {Found} found @param {string} name
 * @param {number} at */
function webpSize(b, found, name, at) {
  if (name === 'VP8X') sized(found, little24(b, at + 4) + 1, little24(b, at + 7) + 1);
  if (name === 'VP8 ') sized(found, little16(b, at + 6) & 0x3fff, little16(b, at + 8) & 0x3fff);
  if (name === 'VP8L') sized(found, (little16(b, at + 1) & 0x3fff) + 1, (little32(b, at + 1) >>> 14 & 0x3fff) + 1);
}

/** Calls `each` for every part between two places. @param {Uint8Array} b @param {number} at @param {number} end
 * @param {(name: string, data: number, length: number, from: number, to: number) => void} each
 * @returns {boolean} whether they fill the room exactly */
function webpParts(b, at, end, each) {
  while (at + 8 <= end) {
    const length = little32(b, at + 4), to = at + 8 + length + (length & 1);
    if (to > end) return false;
    each(words(b, at, 4), at + 8, length, at, to);
    at = to;
  }
  return at === end;
}

/** @param {Uint8Array} b @param {Found} found */
function readWebp(b, found) {
  const end = 8 + little32(b, 4) + (b[4] & 1);
  found.parts.push([0, 12]);
  found.moving = words(b, 12, 4) === 'VP8X' && (b[20] & 2) !== 0;
  if (end > b.length) webpSize(b, found, words(b, 12, 4), 20);
  return end <= b.length && webpParts(b, 12, end, (name, data, length, from, to) => {
    webpSize(b, found, name, data);
    found.moving ||= name === 'ANIM' || name === 'ANMF';
    const tiff = words(b, data, 6) === EXIF ? data + 6 : data;
    if (name === 'EXIF' && !upright(b, tiff, data + length)) found.known = false;
    if (name === 'ICCP' && !isSrgb(b, data, data + length)) found.known = false;
    if (!(name in WEBP_KEPT)) return;
    if (length > WEBP_KEPT[name]) found.known = false;
    if (name === 'ANMF' && !webpParts(b, data + 16, to, (inner, at) => {
      webpSize(b, found, inner, at);
      if (!FRAME_KEPT.has(inner)) found.known = false;
    })) found.known = false;
    found.parts.push([from, to]);
  });
}

/** A GIF's data blocks from `at`: where they end, or -1. @param {Uint8Array} b @param {number} at */
function blocksEnd(b, at) {
  while (at < b.length && b[at]) at += b[at] + 1;
  return at < b.length ? at + 1 : -1;
}

/** @param {number} flags */
const paletteBytes = (flags) => flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0;

/** @param {Uint8Array} b @param {Found} found */
function readGif(b, found) {
  let at = 13 + paletteBytes(b[10]), frames = 0;
  sized(found, little16(b, 6), little16(b, 8));
  found.parts.push([0, at]);
  while (at < b.length) {
    const from = at;
    if (b[at] === 0x3b) return Boolean(found.parts.push([at, at + 1]));
    let kept = true;
    if (b[at] === 0x2c) {
      found.moving = ++frames > 1;
      sized(found, little16(b, at + 1) + little16(b, at + 5), little16(b, at + 3) + little16(b, at + 7));
      at = blocksEnd(b, at + 11 + paletteBytes(b[at + 9]));
    } else if (b[at] === 0x21) {
      const control = b[at + 1] === 0xf9, loop = /^(?:NETSCAPE2\.0|ANIMEXTS1\.0)\x03\x01$/.test(words(b, at + 3, 13));
      at = blocksEnd(b, at + 2);
      kept = control || (loop && at - from === 19);
      if (control && at - from !== 8) found.known = false;
    } else return false;
    if (at < 0) return false;
    if (kept) found.parts.push([from, at]);
  }
  return false;
}

/** An AVIF keeps its parts by position, and many can hold words, so it is never stored as it was. Its size is in the
 * parts named ispe. @param {Uint8Array} b @param {Found} found */
function readAvif(b, found) {
  found.moving = words(b, 8, Math.min(big32(b, 0), 256) - 8).includes('avis');
  for (let at = 0; at + 8 <= b.length;) {
    // 0 runs to the end of the file, and 1 says that the length follows in 64 bits.
    const said = big32(b, at), length = said === 0 ? b.length - at : said === 1 ? big32(b, at + 12) : said;
    const end = Math.min(at + length, b.length);
    if (length < 8) return false;
    if (words(b, at + 4, 4) === 'meta') {
      for (let i = b.indexOf(0x69, at); i >= 0 && i + 16 <= end; i = b.indexOf(0x69, i + 1)) {
        if (words(b, i, 4) === 'ispe' && big32(b, i - 4) === 20) sized(found, big32(b, i + 8), big32(b, i + 12));
      }
    }
    at += length;
  }
  return false;
}

/** @param {Uint8Array} b @returns {[string, (b: Uint8Array, found: Found) => boolean] | null} */
function kindOf(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', readJpeg];
  if (words(b, 0, 8) === PNG_SIGN) return ['image/png', readPng];
  if (/^GIF8[79]a/.test(words(b, 0, 6))) return ['image/gif', readGif];
  if (words(b, 0, 4) === 'RIFF' && words(b, 8, 4) === 'WEBP') return ['image/webp', readWebp];
  return /^ftyp(?:avif|avis|mif1|msf1)/.test(words(b, 4, 8)) ? ['image/avif', readAvif] : null;
}

/** The parts as one file. A WebP's own length and its list of parts follow what is left.
 * @param {Uint8Array} b @param {[number, number][]} parts @param {string} type */
function join(b, parts, type) {
  const clean = new Uint8Array(parts.reduce((sum, [from, to]) => sum + to - from, 0));
  let at = 0;
  for (const [from, to] of parts) {
    clean.set(b.subarray(from, to), at);
    at += to - from;
  }
  if (type === 'image/webp') {
    new DataView(clean.buffer).setUint32(4, clean.length - 8, true);
    if (words(clean, 12, 4) === 'VP8X') clean[20] &= 0x12; // see-through and moving, and nothing else
  }
  return clean;
}

/** What the file holds, or null when it is none of the five kinds a page shows.
 * @param {Uint8Array} bytes @returns {Picture | null} */
export function readPicture(bytes) {
  const kind = kindOf(bytes);
  if (!kind) return null;
  /** @type {Found} */ const found = { parts: [], width: 0, height: 0, moving: false, known: true };
  const [type, read] = kind, whole = read(bytes, found), { width, height, moving, known, parts } = found;
  const size = width && height ? { width, height } : { width: 0, height: 0 };
  return { type, ...size, moving, clean: whole && known ? join(bytes, parts, type) : null };
}
