// The editor has one stylesheet, src/chrome/layout.css (layout only; the look is BarkUI's), at most ratchet.json's
// cssBytes. Agility's own page, never an app that embeds the editor, has src/chrome/writing-page.css for its look, at
// most pageCssBytes. Any other .css file, or a <style> in src/, fails.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { ratchet, srcEmpty } from '../lib/ratchet.mjs';

const ONLY = 'src/chrome/layout.css', PAGE = 'src/chrome/writing-page.css';
// Styles made at run time count as a stylesheet too.
const STYLE = new RegExp([String.raw`<style[\s>]`, String.raw`createElement\(\s*['"\`]style['"\`]`,
  String.raw`new\s+CSSStyleSheet`, 'adoptedStyleSheets', String.raw`insertRule\s*\(`].join('|'), 'i');

export default {
  name: 'css-bytes',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/a stylesheet other than/, /bytes, over/],
  run(root) {
    const r = ratchet(root);
    if (!r) return { inputs: 0, failures: ['ratchet.json is missing'] };
    const list = files(root).filter((p) => p.startsWith('src/'));
    const failures = [];
    for (const f of list) {
      if (f.endsWith('.css') && f !== ONLY && f !== PAGE) failures.push(`${f}: a stylesheet other than ${ONLY}`);
      if (/\.(m?js|html)$/.test(f) && STYLE.test(readFileSync(join(root, f), 'utf8')))
        failures.push(`${f}: a stylesheet other than ${ONLY} (a <style> element)`);
      const most = f === ONLY ? r.cssBytes : f === PAGE ? r.pageCssBytes ?? 0 : Infinity;
      if (statSync(join(root, f)).size > most)
        failures.push(`${f}: ${statSync(join(root, f)).size} bytes, over ${most}`);
    }
    failures.push(...srcEmpty(root, list));
    return { inputs: list.length, failures };
  },
};
