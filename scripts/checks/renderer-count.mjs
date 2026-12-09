// The editor adds one element (<bp-agility>) and no text editor of its own (the plan: draw through the shared
// renderer, edit text in the paper editor). Each custom element definition counts as a renderer; a module that sets
// contenteditable counts as a text editor, and so does each native text box the canvas makes (createElement of a
// textarea under src/canvas: decision 0009's interim box). Each count may only stay at or go below ratchet.json's.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { ratchet, srcEmpty } from '../lib/ratchet.mjs';

const RENDERER = /customElements\s*\??\.\s*define\s*\(/g;
const EDITOR = /contenteditable/i;
const TEXT_BOX = /createElement\s*\(\s*['"`]textarea['"`]\s*\)/gi;

export default {
  name: 'renderer-count',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  // The plant stores 2 text editors and holds one contenteditable and two canvas text boxes (a third outside
  // src/canvas is not one): only the second box tips it over.
  plantExpect: [/renderers: 2, over the stored 1/,
    /text editors: 3 \(1 contenteditable, 2 canvas text boxes\), over the stored 2/],
  run(root) {
    const r = ratchet(root);
    if (!r) return { inputs: 0, failures: ['ratchet.json is missing'] };
    const list = files(root).filter((p) => p.startsWith('src/') && /\.m?js$/.test(p));
    let renderers = 0, editors = 0, boxes = 0;
    for (const f of list) {
      const text = readFileSync(join(root, f), 'utf8');
      renderers += (text.match(RENDERER) ?? []).length;
      if (EDITOR.test(text)) editors++;
      if (f.startsWith('src/canvas/')) boxes += (text.match(TEXT_BOX) ?? []).length;
    }
    const failures = [];
    if (renderers > r.renderers) failures.push(`renderers: ${renderers}, over the stored ${r.renderers}`);
    const all = editors + boxes, parts = `(${editors} contenteditable, ${boxes} canvas text boxes)`;
    if (all > r.textEditors) failures.push(`text editors: ${all} ${parts}, over the stored ${r.textEditors}`);
    failures.push(...srcEmpty(root, list));
    return { inputs: list.length, failures };
  },
};
