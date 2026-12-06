// Seam 5: the editor's chrome is UI SDK elements through BarkUI, and their names, states and roles are the contract
// agents and journeys drive. Interactive markup in src/ must be a `ui-*` element with an accessible name. Read from
// the source (the judge reads the rendered accessibility tree in M1); fails on:
//   an onclick handler or a click listener in chrome code, an element given role="button",
//   a native button, input, select or textarea (made in markup or by createElement),
//   a ui-* control in markup with no aria-label, no aria-labelledby and no text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { srcEmpty } from '../lib/ratchet.mjs';

const NATIVE = /<(button|input|select|textarea)\b|createElement\(\s*['"`](button|input|select|textarea)['"`]/i;
const ONCLICK = /\bonclick\s*=|\.onclick\s*=/i;
const ROLE = /role\s*=\s*\\?['"]button|setAttribute\(\s*['"`]role['"`]\s*,\s*['"`]button/i;
const CLICK = /addEventListener\(\s*['"`]click['"`]/;
const UI_TAG = /<(ui-[a-z-]+)\b([^>]*)>([\s\S]*?)<\/\1>/g;

export default {
  name: 'chrome-elements',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/a native control/, /an onclick handler/, /role="button"/, /a click listener in chrome code/,
    /has no accessible name/],
  run(root) {
    const list = files(root).filter((p) => p.startsWith('src/') && /\.(m?js|html)$/.test(p));
    const failures = [];
    for (const f of list) {
      const text = readFileSync(join(root, f), 'utf8');
      const chrome = /^src\/(chrome|element)\//.test(f);
      text.split('\n').forEach((l, i) => {
        const at = `${f}:${i + 1}`;
        if (NATIVE.test(l)) failures.push(`${at}: a native control; use a BarkUI ui-* element`);
        if (ONCLICK.test(l)) failures.push(`${at}: an onclick handler; use a ui-* element and its action event`);
        if (ROLE.test(l)) failures.push(`${at}: an element given role="button"; use ui-button`);
        if (chrome && CLICK.test(l)) {
          failures.push(`${at}: a click listener in chrome code; listen for the ui-* action`);
        }
      });
      for (const m of text.matchAll(UI_TAG)) {
        const named = /aria-label(ledby)?\s*=/.test(m[2]) || m[3].replace(/<[^>]*>/g, '').trim();
        if (!named) failures.push(`${f}: a ${m[1]} has no accessible name (aria-label, aria-labelledby or text)`);
      }
    }
    failures.push(...srcEmpty(root, list));
    return { inputs: list.length, failures };
  },
};
