// Seam 5: the editor's chrome is UI SDK elements through BarkUI, and their names, states and roles are the contract
// agents and journeys drive. Read from the chrome source (src/chrome, src/element; the canvas may need native
// elements of its own, such as a hidden text box for typing). It fails on:
//   an onclick handler, or an element given role="button";
//   a native button, input, select or textarea that is not a UI SDK slot (BarkUI wraps natives as
//   <ui-button><button data-slot="button">, so a native control must carry data-slot), or one made by createElement;
//   an interactive ui-* part with no accessible name: no aria-label or aria-labelledby on the host or inside it, no
//   text inside it, and no ui-field-label beside it in its ui-field.
// The judge reads the rendered accessibility tree for the same rule in M1.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { srcEmpty } from '../lib/ratchet.mjs';

const NATIVE_TAG = /<(button|input|select|textarea)\b([^>]*)>/gi; // [^>] spans lines, so split tags are read whole
const NATIVE_MADE = /createElement\(\s*['"`](button|input|select|textarea)['"`]/i;
const ONCLICK = /\bonclick\s*=|\.onclick\s*=/i;
const ROLE = /role\s*=\s*\\?['"]button|setAttribute\(\s*['"`]role['"`]\s*,\s*['"`]button/i;
export const INTERACTIVE = ['ui-button', 'ui-checkbox', 'ui-radio-group', 'ui-switch', 'ui-slider', 'ui-select',
  'ui-combobox', 'ui-autocomplete', 'ui-number-input', 'ui-password-input', 'ui-textarea', 'ui-segmented-control',
  'ui-tabs', 'ui-menu', 'ui-menubar', 'ui-trigger-menu', 'ui-command', 'ui-toolbar'];
const PART = new RegExp(`<(${INTERACTIVE.join('|')})\\b([^>]*)>([\\s\\S]*?)</\\1>`, 'g');
const NAMED = /aria-label(?:ledby)?\s*=\s*\\?['"][^'"]+/;

export function lint(text, f) {
  const out = [];
  // a native tag split across lines is read whole: its line is where it opens
  const at0 = (index) => `${f}:${text.slice(0, index).split('\n').length}`;
  for (const m of text.matchAll(NATIVE_TAG)) {
    const before = text.slice(0, m.index); // inside an open ui-* part: more ui-* tags opened than closed before it
    const inside = (before.match(/<ui-[a-z-]+\b/g) ?? []).length > (before.match(/<\/ui-[a-z-]+\s*>/g) ?? []).length;
    const where = at0(m.index);
    if (!/data-slot\s*=/.test(m[2])) out.push(`${where}: a native ${m[1]} that is not a UI SDK slot in a ui-* part`);
    else if (!inside) out.push(`${where}: a native ${m[1]} slot that is not inside a ui-* part`);
  }
  text.split('\n').forEach((l, i) => {
    const at = `${f}:${i + 1}`;
    if (ONCLICK.test(l)) out.push(`${at}: an onclick handler; use a BarkUI ui-* part`);
    if (ROLE.test(l)) out.push(`${at}: an element given role="button"; use ui-button`);
    if (NATIVE_MADE.test(l)) out.push(`${at}: a native control made by createElement; use a BarkUI ui-* part`);
  });
  for (const m of text.matchAll(PART)) {
    const field = text.slice(Math.max(0, m.index - 400), m.index).match(/<ui-field-label\b[^>]*>\s*[^<\s]/);
    const named = NAMED.test(m[2]) || NAMED.test(m[3]) || m[3].replace(/<[^>]*>/g, '').trim() || field;
    if (!named) out.push(`${f}: a ${m[1]} has no accessible name (aria-label, aria-labelledby, text or a field label)`);
  }
  return out;
}

export default {
  name: 'chrome-elements',
  budgetMs: 5000,
  emptyOk: 'src/ does not exist before the first model and geometry ports land',
  plantExpect: [/an onclick handler/, /role="button"/, /not a UI SDK slot/, /made by createElement/,
    /ui-button has no accessible name/, /slot that is not inside a ui-\* part/, /bad\.mjs:5: a native button/],
  run(root) {
    const all = files(root).filter((p) => p.startsWith('src/') && /\.(m?js|html)$/.test(p));
    const list = all.filter((p) => /^src\/(chrome|element)\//.test(p));
    const failures = list.flatMap((f) => lint(readFileSync(join(root, f), 'utf8'), f));
    failures.push(...srcEmpty(root, all));
    return { inputs: list.length, failures };
  },
};
