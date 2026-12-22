// Reading numbers and names out of a picture file's bytes, for picture-file.js. A place past the end reads as nothing.

/** @param {Uint8Array} b @param {number} at @param {number} length */
export function words(b, at, length) {
  let text = '';
  for (let i = at; i < at + length && i < b.length; i++) text += String.fromCharCode(b[i]);
  return text;
}

/** @param {Uint8Array} b @param {number} at */
export const big16 = (b, at) => b[at] << 8 | b[at + 1];
/** @param {Uint8Array} b @param {number} at */
export const big32 = (b, at) => (b[at] << 24 | b[at + 1] << 16 | b[at + 2] << 8 | b[at + 3]) >>> 0;
/** @param {Uint8Array} b @param {number} at */
export const little16 = (b, at) => b[at] | b[at + 1] << 8;
/** @param {Uint8Array} b @param {number} at */
export const little24 = (b, at) => little16(b, at) | b[at + 2] << 16;
/** @param {Uint8Array} b @param {number} at */
export const little32 = (b, at) => (little24(b, at) | b[at + 3] << 24) >>> 0;

/** Whether an Exif part leaves the picture as it is: it can be followed, and says nothing or "upright".
 * @param {Uint8Array} b @param {number} at where its TIFF header starts @param {number} end */
export function upright(b, at, end) {
  const order = words(b, at, 4), little = order === 'II*\0';
  if (!little && order !== 'MM\0*') return false;
  const short = (/** @type {number} */ i) => little ? little16(b, i) : big16(b, i);
  const list = at + (little ? little32(b, at + 4) : big32(b, at + 4)), count = list + 2 <= end ? short(list) : -1;
  if (count < 0 || list + 2 + count * 12 > end) return false;
  for (let entry = list + 2; entry < list + 2 + count * 12; entry += 12) {
    if (short(entry) === 0x0112 && short(entry + 8) !== 1) return false;
  }
  return true;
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
