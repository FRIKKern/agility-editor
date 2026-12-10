const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder('utf-8', { ignoreBOM: true });

/** @param {string} fragment */
function decodeFragment(fragment) {
  const bytes = UTF8_ENCODER.encode(fragment);
  let length = 0;
  for (let index = 0; index < bytes.length; index++) {
    let byte = bytes[index];
    if (byte === 0x25 && index + 2 < bytes.length) {
      const hex = String.fromCharCode(bytes[index + 1], bytes[index + 2]);
      if (/^[0-9a-f]{2}$/i.test(hex)) {
        byte = Number.parseInt(hex, 16);
        index += 2;
      }
    }
    bytes[length++] = byte;
  }
  return UTF8_DECODER.decode(bytes.subarray(0, length));
}

/** @param {string} url */
export const linkFragment = (url) => new URL(url, 'about:blank').hash.slice(1);

/** HTML tries the URL spelling before the percent-decoded one.
 * @param {ReadonlyMap<string, number>} targets @param {string} fragment
 */
export const anchorCount = (targets, fragment) => targets.get(fragment) ?? targets.get(decodeFragment(fragment)) ?? 0;
