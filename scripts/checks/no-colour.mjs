// No colour values in the editor: colour comes from BarkUI's tokens (var(--bark-*), var(--ui-*)) only. A hex colour,
// a colour function (rgb, hsl, hwb, lab, lch, oklab, oklch, color, color-mix) or a CSS named colour in src/ fails:
// anywhere in CSS, and in JS anywhere for hex and functions, inside any string or template literal (across lines too)
// for named colours (comments are read for hex and functions; a value in a comment gets copied).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANVAS_WORDS } from '../../src/canvas/prose.js';
import { SITE_CSS } from '../../src/canvas/page-css.js';
import { LIVE_CSS } from '../lib/dev-live-page.mjs';
import { files } from '../lib/files.mjs';
import { srcEmpty } from '../lib/ratchet.mjs';
import { CSS_COLOURS, colourValues } from '../lib/css-colours.mjs';
import ts from 'typescript';

const named = (text) => (text.toLowerCase().match(/[a-z][a-z-]*/g) ?? []).find((w) => CSS_COLOURS.has(w));

/** @param {string} file @param {string} text */
function literals(file, text) {
  if (file.endsWith('.html')) return (text.match(/"[^"]*"|'[^']*'/g) ?? []).join(' ');
  const parts = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  /** @param {ts.Node} node */
  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) parts.push(node.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return parts.join(' ');
}

/** Scan source literals independently of the running renderer. @param {string} root */
export function sourceColours(root) {
  const list = files(root).filter((p) => p.startsWith('src/') && /\.(m?js|css|html)$/.test(p));
  const failures = [];
  for (const f of list) {
    const text = readFileSync(join(root, f), 'utf8');
    failures.push(...colourValues(f, text));
    const scope = /\.css$/.test(f) ? text.replace(/var\([^)]*\)/g, '') : literals(f, text);
    const hit = named(scope);
    if (hit) failures.push(`${f}: a named colour (${hit})`);
  }
  failures.push(...srcEmpty(root, list));
  return { inputs: list.length, failures };
}

export default {
  name: 'no-colour',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/a colour function/, /a hex colour/, /apostrophe\.mjs: a named colour \(crimson\)/,
    /regex\.mjs: a named colour \(crimson\)/, /inline\.mjs:1: a hex colour/],
  run(root) {
    const result = sourceColours(root);
    // An imported renderer can only prove its own checkout. A missing comparison fails the gate.
    if (resolve(root, 'scripts/checks/no-colour.mjs') !== fileURLToPath(import.meta.url)) {
      result.failures.push('no-colour: renderer root differs from the checked tree');
      return result;
    }
    for (const [name, css] of Object.entries({ CANVAS_WORDS, SITE_CSS, LIVE_CSS })) {
      result.failures.push(...colourValues(name, css));
    }
    return result;
  },
};
