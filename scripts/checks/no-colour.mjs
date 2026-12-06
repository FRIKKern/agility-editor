// No colour values in the editor: colour comes from BarkUI's tokens (var(--bark-*), var(--ui-*)) only. A hex colour,
// a colour function (rgb, hsl, hwb, lab, lch, oklab, oklch, color, color-mix) or a CSS named colour in src/ fails:
// anywhere in CSS, and in JS anywhere for hex and functions, inside string literals for named colours. Comments are
// read too: a value in a comment gets copied.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';

const FUNCS = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;
const HEX = /(?<![\w&])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i;
const NAMES = 'red green blue black white gray grey orange yellow purple pink brown cyan magenta navy teal olive '
  + 'maroon lime aqua fuchsia silver gold indigo violet coral salmon crimson tomato';
const NAMED = new RegExp(`(?<![\\w-])(?:${NAMES.split(' ').join('|')})(?![\\w-])`, 'i');
const strings = (line) => (line.match(/(['"`])(?:(?!\1).)*\1/g) ?? []).join(' ');

export default {
  name: 'no-colour',
  budgetMs: 5000,
  emptyOk: 'src/ holds no code or CSS before the first model and geometry ports land',
  plantExpect: [/a colour function/, /a hex colour/, /a named colour/],
  run(root) {
    const list = files(root).filter((p) => p.startsWith('src/') && /\.(m?js|css|html)$/.test(p));
    const failures = [];
    for (const f of list) {
      const css = /\.css$/.test(f);
      readFileSync(join(root, f), 'utf8').split('\n').forEach((l, i) => {
        if (FUNCS.test(l)) failures.push(`${f}:${i + 1}: a colour function`);
        if (HEX.test(l)) failures.push(`${f}:${i + 1}: a hex colour`);
        const named = NAMED.test(css ? l.replace(/var\([^)]*\)/g, '') : strings(l));
        if (named) failures.push(`${f}:${i + 1}: a named colour`);
      });
    }
    return { inputs: list.length, failures };
  },
};
