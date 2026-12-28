// Copy my edit. A space usually ends a data address. In SVG, even partly encoded, it can be inside the picture.
// Stop each search before another possible start, even for unfinished addresses and tags.
const TYPE = /\bdata:(?:image|video|audio|font|text|application)\/[^\s,:]+,/gi;
const SVG = /\s*(?:<\?xml\b[^<>]*\?>\s*)?(?:<!--[^<>]*-->\s*)?(?:<|%3c)svg\b/iy;
const ATTRIBUTE = /(?:\s|%20)+[\w:.-]+(?:\s|%20)*(?:=|%3d)/iy;
const EDGE = /(<|%3c)|(\/|%2f)?(?:>|%3e)/gi;
const END = /(?:<|%3c)(?:(\/|%2f)svg(?:\s|%20)*(?:>|%3e)|svg\b)/gi;
const BASE64 = /[a-z0-9+/]+={0,2}/iy;
const MORE = /\r?\n([a-z0-9+/]{2,76}={0,2})(?=\r?\n|$)/iy;
// The last base64 digit has four zero bits before ==, two before =. “Sum=” is a word even on a line of its own.
const PADDED = /(?:[AQgw]==|[AEIMQUYcgkosw048]=)$/;
const TOKEN = /[^\s<>"']+/y;

/** A continuation must fill a line of its own. After a short line only a lone double-padded quartet is clear.
 * @param {string} text @param {number} start */
function base64End(text, start) {
  BASE64.lastIndex = start;
  const first = BASE64.exec(text)?.[0];
  if (!first || first.endsWith('=')) return BASE64.lastIndex;
  const width = first.length;
  let end = BASE64.lastIndex;
  MORE.lastIndex = end;
  for (let match; (match = MORE.exec(text));) {
    const line = match[1];
    if (line.length % 4 || (line.endsWith('=') && !PADDED.test(line))) break;
    if (width !== 64 && width !== 76)
      return width % 4 === 0 && line.length === 4 && line.endsWith('==') ? MORE.lastIndex : end;
    if (line.length > width) break;
    if (line.endsWith('=')) return MORE.lastIndex;
    if (line.length !== width) break; // “Keep” could be base64 too.
    end = MORE.lastIndex;
  }
  return end;
}

/** @param {string} text @param {number} start @param {string} type */
function endOf(text, start, type) {
  if (/;base64,$/i.test(type)) return base64End(text, start);
  SVG.lastIndex = start;
  if (SVG.test(text)) {
    EDGE.lastIndex = SVG.lastIndex;
    const edge = EDGE.exec(text);
    if (!edge || edge[1]) return SVG.lastIndex; // another tag before the opening tag finished
    if (edge[2]) return EDGE.lastIndex; // self-closing
    END.lastIndex = EDGE.lastIndex;
    if (END.exec(text)?.[1]) return END.lastIndex;
    // No closing tag before the next SVG. A later “>” can belong to a sentence instead of the opening tag.
    ATTRIBUTE.lastIndex = SVG.lastIndex;
    return edge.index === SVG.lastIndex || ATTRIBUTE.test(text) ? EDGE.lastIndex : SVG.lastIndex;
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
