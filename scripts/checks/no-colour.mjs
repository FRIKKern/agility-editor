// No colour values in the editor: colour comes from BarkUI's tokens (var(--bark-*), var(--ui-*)) only. A hex colour,
// a colour function (rgb, hsl, hwb, lab, lch, oklab, oklch, color, color-mix) or a CSS named colour in src/ fails:
// anywhere in CSS, and in JS anywhere for hex and functions, inside any string or template literal (across lines too)
// for named colours (comments are read for hex and functions; a value in a comment gets copied).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { srcEmpty } from '../lib/ratchet.mjs';
import { CSS_COLOURS } from '../lib/css-colours.mjs';

const FUNCS = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\s*\(/i;
const HEX = /(?<![\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i;
const LITERALS = /(['"`])(?:\\.|(?!\1)[\s\S])*?\1/g;
const named = (text) => (text.toLowerCase().match(/[a-z][a-z-]*/g) ?? []).find((w) => CSS_COLOURS.has(w));
// JS with its comments blanked out, so an apostrophe in a comment cannot shift the string literals after it.
function code(text) {
  let out = '', quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += next ?? ''; i++; } else if (c === quote) quote = null;
    } else if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      out += ' ';
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
    }
  }
  return out;
}

export default {
  name: 'no-colour',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/a colour function/, /a hex colour/, /a named colour/, /apostrophe\.mjs: a named colour \(crimson\)/],
  run(root) {
    const list = files(root).filter((p) => p.startsWith('src/') && /\.(m?js|css|html)$/.test(p));
    const failures = [];
    for (const f of list) {
      const text = readFileSync(join(root, f), 'utf8');
      text.split('\n').forEach((l, i) => {
        if (FUNCS.test(l)) failures.push(`${f}:${i + 1}: a colour function`);
        if (HEX.test(l)) failures.push(`${f}:${i + 1}: a hex colour`);
      });
      const scope = /\.css$/.test(f) ? text.replace(/var\([^)]*\)/g, '') : (code(text).match(LITERALS) ?? []).join(' ');
      const hit = named(scope);
      if (hit) failures.push(`${f}: a named colour (${hit})`);
    }
    failures.push(...srcEmpty(root, list));
    return { inputs: list.length, failures };
  },
};
