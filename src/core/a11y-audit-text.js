// The audit's text rules on built-ins taken at load: a regular expression runs only through the taken exec, and a
// string is never replaced, split or searched by a String member a page could swap. Values are the audit's own copies.
import { isRecord, put } from './a11y-audit-read.js';

/** @typedef {Record<string, unknown>} Rec */

const apply = Reflect.apply, exec = RegExp.prototype.exec, trim = String.prototype.trim;
const GENERIC_MEDIA = /^(?:an? |the )?(?:image|picture|photo|figure|media|graphic|video|audio)(?: of)?$/i;
const ALT_PLACEHOLDER = /^(?:alt text|description|placeholder|untitled|n\/?a)$/i;
const MEDIA_FILE = /^\S+\.(?:avif|gif|jpe?g|png|svg|webp|mp3|mp4|ogg|wav|webm)(?:[?#]\S*)?$/i;
const MEDIA_URL = /^(?:[a-z][a-z\d+.-]*:\S|\/\/|\.{0,2}\/)/i;
const VISIBLE_RUN = /[^\p{Default_Ignorable_Code_Point}]+/gu, WORD_RUN = /[\p{L}\p{N}/]+/gu;
const LETTER = /[\p{L}\p{N}]/u;

/** Whether `pattern` matches `value`, by the taken exec. @param {RegExp} pattern @param {string} value */
const matches = (pattern, value) => apply(exec, pattern, [value]) !== null;

/** Each match of a global `pattern` in `value`, joined by `between`. @param {RegExp} pattern @param {string} value
 * @param {string} between */
function runs(pattern, value, between) {
  let out = '', first = true;
  pattern.lastIndex = 0;
  for (let match = apply(exec, pattern, [value]); match !== null; match = apply(exec, pattern, [value])) {
    out += first ? match[0] : between + match[0];
    first = false;
  }
  return out;
}

/** A string without default-ignorable code points, trimmed; anything else is ''. @param {unknown} value */
export const text = (value) => typeof value === 'string' ? apply(trim, runs(VISIBLE_RUN, value, ''), []) : '';

/** @param {unknown} value */
export const meaningfulText = (value) => matches(LETTER, text(value));

/** Whether `description` names the media rather than its file or a placeholder. @param {string} description
 * @param {string[]} src */
function describes(description, src) {
  const words = runs(WORD_RUN, description, ' ');
  if (!meaningfulText(words) || matches(GENERIC_MEDIA, words) || matches(ALT_PLACEHOLDER, words)) return false;
  if (matches(MEDIA_URL, description) || matches(MEDIA_FILE, description)) return false;
  for (let i = 0; i < src.length; i += 1) if (src[i] === description) return false;
  return true;
}

/** @param {Rec} block */
export function hasMediaDescription(block) {
  /** @type {Rec[]} */ const sources = [];
  /** @type {string[]} */ const src = [];
  const candidates = [block, block.content, block.child];
  for (let i = 0; i < 3; i += 1) {
    const source = candidates[i];
    if (!isRecord(source)) continue;
    put(sources, sources.length, source);
    put(src, src.length, text(source.src));
  }
  for (let i = 0; i < sources.length; i += 1) {
    if (describes(text(sources[i].alt), src) || describes(text(sources[i].description), src)) return true;
  }
  return false;
}
