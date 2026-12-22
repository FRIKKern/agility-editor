// Whether a stored text is something other than words: an address, an id, a key, a reference or stored JSON. Asked
// only of a type nobody told us about, where a field may hold anything (plain-read.js). A text people wrote counts as
// words when in doubt: one that mixes such a token with other words is shown whole. Only the first LOOK characters
// are read. Built-ins are taken at load.
import { cut, matches, trimmed } from './plain-tools.js';

/** A name in code, such as `raw_mode`. */
const NAME = /[^\s_]_+[^\s_]/;
const LOOK = 2000, parse = JSON.parse;
const SPACE = /\s/;
/** Any address with a scheme, a data address, a Windows path. */
const ADDRESS = /^(?:[a-z][a-z\d+.-]*:\/\/|\/\/|data:|blob:|[a-z]:\\)/i;
/** `task:abc`, `paper:foo.bar`. Another word before a colon counts only when what follows looks like a path. */
const REFERENCE = new RegExp('^(?:(?:task|commit|paper|doc|page|block|image|file|asset|field|user|issue|ref|id|urn'
  + '|s3|gs):\\S|[a-z][\\w-]*:[^\\s:]*[/_])', 'i');
/** A path from the site or this folder, or any path to a file, or a picture, film or sound by its file name. */
const PATH = new RegExp('^(?:\\.{0,2}/[^\\s/]|[^\\s/]+/\\S*\\.[a-z\\d]{2,5}$|[^\\s/]+\\.'
  + '(?:png|jpe?g|gif|webp|avif|svg|ico|mp[34]|webm|mov|wav|ogg|vtt|srt|cast)$)', 'i');
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
/** A hash: hexadecimal with both a digit and a letter. */
const HASH = /^(?=[a-f]*\d)(?=\d*[a-f])[\da-f]{8,}$/;
const LONG_HASH = /^[\da-f]{20,}$/i;
const JWT = /^eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?$/;
const KEY = /^(?:sk|pk|rk|gh[a-z]|glpat|xox[a-z]|AKIA|AIza)[-_A-Z\d]\S{12,}/;
const KEY_LIKE = /^[\w+/=.~-]{20,}$/;
const JSON_START = /^(?:\{\s*"(?:[^"\\]|\\.)*"\s*:|\[\s*(?:\{\s*"|"(?:[^"\\]|\\.)*"\s*[,\]]))/;

/** How often a long token turns from letter to digit or back, or from small to capital letters: a made-up key does it
 * all the time, a long word or a name with a year in it a few times. Hyphens do not count. @param {string} token */
function turns(token) {
  let last = '', digits = 0, capitals = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i], kind = c >= '0' && c <= '9' ? 'digit' : c >= 'A' && c <= 'Z' ? 'capital'
      : c >= 'a' && c <= 'z' ? 'small' : '';
    if (!kind) continue;
    if (last && (kind === 'digit') !== (last === 'digit')) digits++;
    if (last === 'small' && kind === 'capital') capitals++;
    last = kind;
  }
  return { digits, capitals };
}

/** @param {string} token */
function isKey(token) {
  if (matches(JWT, token) || matches(KEY, token) || matches(UUID, token) || matches(HASH, token)
    || matches(LONG_HASH, token)) return true;
  if (!matches(KEY_LIKE, token)) return false;
  const { digits, capitals } = turns(token);
  return digits >= 4 || (token.length >= 24 && capitals > token.length / 5 + 1);
}

/** An address or a reference to a thing inside the house. @param {string} token */
export const isReference = (token) => matches(ADDRESS, token) || matches(REFERENCE, token) || matches(PATH, token)
  || isKey(token);

/** Stored JSON, also when only its start is here. @param {string} text */
function isJson(text) {
  if (matches(JSON_START, text)) return true;
  if ((text[0] !== '{' && text[0] !== '[') || text.length >= LOOK) return false;
  try { return typeof parse(text) === 'object'; } catch { return false; }
}

/** Whether a whole text is no words: JSON, or nothing but tokens that are not. @param {string} raw */
export function isInternal(raw) {
  const text = trimmed(cut(raw, 0, LOOK));
  if (!text) return false;
  if (isJson(text)) return true;
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && !matches(SPACE, text[i])) continue;
    const token = cut(text, from, i);
    from = i + 1;
    if (token && !matches(NAME, token) && !isReference(token)) return false;
  }
  return true;
}
