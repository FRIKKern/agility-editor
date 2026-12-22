// The one rule for a web address typed without its start, used by every address box (../chrome/address-box.js).
import { fieldIssue } from './block-content.js';

export const START = 'https://';
const { exec } = RegExp.prototype, { trim } = String.prototype, { apply } = Reflect;
const matches = (/** @type {RegExp} */ pattern, /** @type {string} */ text) => apply(exec, pattern, [text]) !== null;

// Dotted names, the last of letters only (so no IP address, version or decimal), then maybe a full stop and a port,
// then the end, a path, a query or a fragment. Nothing with a scheme, a space or an @ before the path fits.
const HOST = new RegExp(String.raw`^(?:[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}-]*[\p{L}\p{N}\p{M}])?\.)+`
  + String.raw`(?:xn--[a-z\d-]+|\p{L}[\p{L}\p{M}]+)\.?(?::\d{1,5})?(?:[/?#]|$)`, 'iu');
const WWW = /^www\./i, ONLY_WWW = /^www\.[^./?#:]+\.?(?:[:/?#]|$)/i;
// "about.html" is a file beside the page, not a site. Endings that are also busy country names (.pl, .ai) are not here.
const FILE = new RegExp('^[^/?#:]+\\.(?:[sx]?html?|php\\d?|aspx?|jspx?|css|m?js|json|xml|txt|csv|md|pdf|rtf'
  + '|docx?|xlsx?|pptx?|od[tsp]|png|jpe?g|gif|webp|avif|svg|bmp|ico|heic|tiff?|mp[34]|mov|wav|webm|zip|gz|rar)'
  + '\\.?(?:[:/?#]|$)', 'i');

/**
 * A field's words with https:// in front when they look like a web address without its start and pass the field's own
 * check that way; anything else as it was given. Spaces around the address go; the rest stays as typed.
 * @param {'href' | 'src'} key @param {string} words
 */
export function completeAddress(key, words) {
  const text = apply(trim, words, []);
  if (!matches(HOST, text) || matches(ONLY_WWW, text) || (matches(FILE, text) && !matches(WWW, text))) return words;
  const address = START + text;
  return fieldIssue(key, address) ? words : address;
}
