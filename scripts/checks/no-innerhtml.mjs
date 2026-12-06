// The editor never writes HTML strings into the page: no innerHTML or outerHTML assignment, no insertAdjacentHTML,
// no document.write in src/. Nodes are built with the DOM API.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { srcEmpty } from '../lib/ratchet.mjs';

const WRITES = new RegExp([
  String.raw`\.(?:inner|outer)HTML\s*\+?=(?!=)`, String.raw`\??\.insertAdjacentHTML\s*\(`,
  String.raw`\b(?:setHTMLUnsafe|parseHTMLUnsafe|createContextualFragment)\s*\(`, String.raw`\.write(?:ln)?\s*\(`,
  // the names themselves, so computed access (el['innerHTML']) and Reflect.set(el, 'outerHTML', ...) are caught too
  String.raw`\b(?:inner|outer)HTML\b`, String.raw`\binsertAdjacentHTML\b`,
].join('|'));

export default {
  name: 'no-innerhtml',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/paint\.mjs:1: writes an HTML string/, /computed\.mjs:1: writes an HTML string/,
    /computed\.mjs:2: writes an HTML string/],
  run(root) {
    const list = files(root).filter((p) => p.startsWith('src/') && /\.m?js$/.test(p));
    const failures = [];
    for (const f of list) {
      readFileSync(join(root, f), 'utf8').split('\n').forEach((l, i) => {
        if (WRITES.test(l)) failures.push(`${f}:${i + 1}: writes an HTML string into the page`);
      });
    }
    failures.push(...srcEmpty(root, list));
    return { inputs: list.length, failures };
  },
};
