// Copy my edit. A space usually ends a data address. In raw SVG it can be inside the picture.
// Stop each search before another possible start, even for unfinished addresses and tags.
const TYPE = /\bdata:(?:image|video|audio|font|text|application)\/[^\s,:]+,/gi;
const SVG = /\s*<svg\b[^<>]*>/iy;
const END = /<\/svg\s*>|<svg\b/gi;
const BASE64 = /[a-z0-9+/]+={0,2}/iy;
const LAST = /\r?\n([a-z0-9+/]+={1,2})(?=\s|$)/iy;
const TOKEN = /[^\s<>"']+/y;

/** @param {string} text @param {number} start @param {string} type */
function endOf(text, start, type) {
  SVG.lastIndex = start;
  const tag = SVG.exec(text);
  if (tag) {
    if (tag[0].endsWith('/>')) return SVG.lastIndex;
    END.lastIndex = SVG.lastIndex;
    return END.exec(text)?.[0].startsWith('</') ? END.lastIndex : SVG.lastIndex;
  }
  if (/;base64,$/i.test(type)) {
    BASE64.lastIndex = start;
    const first = BASE64.exec(text);
    if (!first || first[0].endsWith('=')) return BASE64.lastIndex;
    // A new line like “Keep” could itself be base64. Only take a continuation with explicit padding.
    LAST.lastIndex = BASE64.lastIndex;
    const last = LAST.exec(text);
    return last && (first[0].length + last[1].length) % 4 === 0 ? LAST.lastIndex : BASE64.lastIndex;
  }
  TOKEN.lastIndex = start;
  return TOKEN.test(text) ? TOKEN.lastIndex : 0;
}

/** Keep the address alone for comparison with the saved page. @param {string} text @param {Set<string>} pictures */
export function withoutPictures(text, pictures) {
  const parts = [];
  let from = 0;
  TYPE.lastIndex = 0;
  for (let match; (match = TYPE.exec(text));) {
    const end = endOf(text, TYPE.lastIndex, match[0]);
    if (!end) continue;
    pictures.add(text.slice(match.index, end));
    parts.push(text.slice(from, match.index));
    from = TYPE.lastIndex = end;
  }
  return from ? parts.join('') + text.slice(from) : text;
}
