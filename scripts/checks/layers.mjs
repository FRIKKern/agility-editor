// The editor's layers import leftwards only:
//   model <- ops <- history <- geometry <- core <- canvas <- chrome <- element.
// A file under src/ must sit in one of those folders, and the pure layers (model to core) never touch document,
// window or navigator. Until src/ has code this check reads nothing, which is allowed.
import { readFileSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';
import { codeFiles, LAYERS, PURE, layerOf, srcEmpty } from '../lib/ratchet.mjs';
import { code } from '../lib/js-code.mjs';

const FROM = String.raw`^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]`;
const BARE = String.raw`^\s*import\s*['"]([^'"]+)['"]`, DYNAMIC = String.raw`import\(\s*['"\`]([^'"\`$]+)['"\`]`;
const IMPORT = new RegExp(`${FROM}|${BARE}|${DYNAMIC}`, 'gm');
// A dynamic import must name its module as one string literal, so the layer it reaches can be read.
const LOOSE_IMPORT = /\bimport\s*\((?!\s*(['"`])[^'"`$]*\1\s*(?:,[^)]*)?\))/g;
const DOM = /\b(?:document|window|navigator|globalThis\s*\??\.\s*document)\s*\??\./;

export default {
  name: 'layers',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/a dynamic import whose module is not a string literal/, /imports .* a layer to its right/,
    /touches document, window or navigator/, /is not in a layer folder/],
  run(root) {
    const list = codeFiles(root, ['src']);
    const failures = [];
    for (const f of list) {
      const layer = layerOf(f);
      if (layer === '?') { failures.push(`${f}: is not in a layer folder (${LAYERS.join(', ')})`); continue; }
      const text = readFileSync(join(root, f), 'utf8');
      for (const m of text.matchAll(IMPORT)) {
        const spec = m[1] || m[2] || m[3];
        if (!spec.startsWith('.')) continue;
        const target = layerOf(normalize(join(dirname(f), spec)));
        if (target && target !== '?' && LAYERS.indexOf(target) > LAYERS.indexOf(layer))
          failures.push(`${f}: imports ${spec}, a layer to its right (${layer} -> ${target})`);
      }
      // read on the whole file with comments blanked, so import(\n x) and import/**/(x) are caught too
      const body = code(text);
      for (const m of body.matchAll(LOOSE_IMPORT)) {
        const line = body.slice(0, m.index).split('\n').length;
        failures.push(`${f}:${line}: a dynamic import whose module is not a string literal`);
      }
      if (PURE.has(layer) && DOM.test(text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')))
        failures.push(`${f}: touches document, window or navigator in the pure layer ${layer}`);
    }
    failures.push(...srcEmpty(root, list));
    return { inputs: list.length, failures };
  },
};
