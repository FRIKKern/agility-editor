// A mail link's fragment and how many anchors it reaches. Built-ins are taken at load and called through apply, so a
// page that replaces them later changes no fragment or count. A fragment is read only from a string, and anchor
// targets only from a Map's own entries or an own data `get` function: no getter, prototype or coercion supplies a
// value, and a proxy trap that throws is refused as data with a fresh error.
const apply = Reflect.apply, construct = Reflect.construct, describe = Reflect.getOwnPropertyDescriptor;
const protoOf = Reflect.getPrototypeOf, hasOwn = Object.hasOwn;
const SavedTypeError = TypeError, SavedURL = URL, canParse = URL.canParse;
const hashOf = /** @type {() => string} */ (apply(describe, undefined, [URL.prototype, 'hash']).get);
const slice = String.prototype.slice, mapGet = Map.prototype.get;
const SavedUint8Array = Uint8Array, TYPED = apply(protoOf, undefined, [Uint8Array.prototype]);
const lengthOf = /** @type {() => number} */ (apply(describe, undefined, [TYPED, 'length']).get);
const bufferOf = /** @type {() => ArrayBuffer} */ (apply(describe, undefined, [TYPED, 'buffer']).get);
const offsetOf = /** @type {() => number} */ (apply(describe, undefined, [TYPED, 'byteOffset']).get);
const encode = TextEncoder.prototype.encode, decode = TextDecoder.prototype.decode;
const UTF8_ENCODER = apply(construct, undefined, [TextEncoder, []]);
const UTF8_DECODER = apply(construct, undefined, [TextDecoder, ['utf-8', { __proto__: null, ignoreBOM: true }]]);

/** A fresh TypeError from the constructor taken at load, called through apply. @param {string} message
 * @returns {Error} */
const typeError = (message) => apply(SavedTypeError, undefined, [message]);

/** The value of one hex digit's UTF-8 byte, or -1. @param {number} byte */
const hexDigit = (byte) => byte >= 0x30 && byte <= 0x39 ? byte - 0x30
  : byte >= 0x41 && byte <= 0x46 ? byte - 0x37 : byte >= 0x61 && byte <= 0x66 ? byte - 0x57 : -1;

/** The fragment with each %XX decoded as a UTF-8 byte; a % without two hex digits stays as it is.
 * @param {string} fragment */
function decodeFragment(fragment) {
  const bytes = /** @type {Uint8Array} */ (apply(encode, UTF8_ENCODER, [fragment]));
  const size = apply(lengthOf, bytes, []);
  let length = 0;
  for (let index = 0; index < size; index++) {
    let byte = bytes[index];
    if (byte === 0x25 && index + 2 < size) {
      const high = hexDigit(bytes[index + 1]), low = hexDigit(bytes[index + 2]);
      if (high >= 0 && low >= 0) {
        byte = high * 16 + low;
        index += 2;
      }
    }
    bytes[length++] = byte;
  }
  const view = apply(construct, undefined, [SavedUint8Array, [apply(bufferOf, bytes, []), apply(offsetOf, bytes, []),
    length]]);
  return /** @type {string} */ (apply(decode, UTF8_DECODER, [view]));
}

/** The fragment of a link, without its '#', as a URL parser spells it. @param {string} url */
export function linkFragment(url) {
  if (typeof url !== 'string') throw typeError('a link must be a string');
  if (!apply(canParse, undefined, [url, 'about:blank'])) throw typeError('a link must parse as a URL');
  const parsed = apply(construct, undefined, [SavedURL, [url, 'about:blank']]);
  return /** @type {string} */ (apply(slice, apply(hashOf, parsed, []), [1]));
}

/** A lookup over a Map's own entries, or over an own data `get` function; anything else, or a `get` that throws, is
 * refused with a fresh error.
 * @param {unknown} targets @returns {(key: string) => unknown} */
function lookup(targets) {
  if ((typeof targets !== 'object' && typeof targets !== 'function') || targets === null) {
    throw typeError('anchor targets must be a Map');
  }
  try {
    apply(mapGet, targets, ['']);
    return (key) => apply(mapGet, targets, [key]);
  } catch {
    // Not a Map: a record whose own data `get` reads the targets (mail-links.js).
  }
  let slot;
  try {
    slot = apply(describe, undefined, [targets, 'get']);
  } catch {
    throw typeError('anchor targets must be a Map or own data get');
  }
  const get = slot !== undefined && apply(hasOwn, undefined, [slot, 'value']) ? slot.value : undefined;
  if (typeof get !== 'function') throw typeError('anchor targets must be a Map or own data get');
  return (key) => {
    try {
      return apply(get, targets, [key]);
    } catch {
      throw typeError('anchor targets get must not throw');
    }
  };
}

/** HTML tries the URL spelling before the percent-decoded one. A count that is not a number is no count.
 * @param {ReadonlyMap<string, number>} targets @param {string} fragment */
export function anchorCount(targets, fragment) {
  if (typeof fragment !== 'string') throw typeError('a fragment must be a string');
  const get = lookup(targets), spelled = get(fragment);
  if (typeof spelled === 'number') return spelled;
  const decoded = get(decodeFragment(fragment));
  return typeof decoded === 'number' ? decoded : 0;
}
