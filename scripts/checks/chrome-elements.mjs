// Seam 5: the editor's chrome is UI SDK elements through BarkUI, and their names, states and roles are the contract
// agents and journeys drive. Read from the chrome source (src/chrome, src/element and the standalone index.html; the
// canvas may need native elements of its own, such as a hidden text box for typing). It fails on:
//   an onclick handler, or an element given role="button";
//   a native button, input, select or textarea that is not a UI SDK slot (BarkUI wraps natives as
//   <ui-button><button data-slot="button">, so a native control must carry data-slot), or one made by createElement;
//   a native control made by createElementNS that is not given data-slot and appended to a part made as ui-*;
//   an interactive ui-* part with no accessible name: no aria-label or aria-labelledby on the host or inside it, no
//   text inside it, and no ui-field-label beside it in its ui-field.
// The judge reads the rendered accessibility tree for the same rule in M1.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';
import { srcEmpty } from '../lib/ratchet.mjs';

const NATIVE_TAG = /<(button|input|select|textarea)\b([^>]*)>/gi; // [^>] spans lines, so split tags are read whole
const NATIVE_MADE = /createElement\(\s*['"`](button|input|select|textarea)['"`]/i;
// createElementNS makes a native control too. It is read as a slot only within the {…} block it is made in: there
// its variable is assigned once, given data-slot, and appended to a variable that the same block assigns once, from
// createElement('ui-…'). A name from another function, a parameter or a second assignment does not count.
const NATIVE_NS = /(?:\b(\w+)\s*=[^=;\n]*?)?createElementNS\(\s*[^,]+,\s*['"`](button|input|select|textarea)['"`]/g;
// strings and comments, blanked before braces are counted, so a brace in them does not end a block
const QUOTED = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`/g;
const ONCLICK = /\bonclick\s*=|\.onclick\s*=/i;
const ROLE = /role\s*=\s*\\?['"]button|setAttribute\(\s*['"`]role['"`]\s*,\s*['"`]button/i;
export const INTERACTIVE = ['ui-button', 'ui-checkbox', 'ui-radio-group', 'ui-switch', 'ui-slider', 'ui-select',
  'ui-combobox', 'ui-autocomplete', 'ui-number-input', 'ui-password-input', 'ui-textarea', 'ui-segmented-control',
  'ui-tabs', 'ui-menu', 'ui-menubar', 'ui-trigger-menu', 'ui-command', 'ui-toolbar'];
const PART = new RegExp(`<(${INTERACTIVE.join('|')})\\b([^>]*)>([\\s\\S]*?)</\\1>`, 'g');
const NAMED = /aria-label(?:ledby)?\s*=\s*\\?['"][^'"]+/;

/** The innermost {…} block around index (the whole text at the top level), and the same with strings and comments
 * blanked, so names are matched in code only and literals are read from the block at the same place.
 * @param {string} text @param {number} index */
function blockAt(text, index) {
  const b = text.replace(QUOTED, (q) => q.replace(/[^\n]/g, ' '));
  let start = -1, end = b.length;
  for (let i = index - 1, depth = 0; i >= 0 && start < 0; i--) {
    if (b[i] === '}') depth++;
    else if (b[i] === '{') { if (depth) depth--; else start = i; }
  }
  for (let i = start + 1, depth = 0; start >= 0 && i < b.length && end === b.length; i++) {
    if (b[i] === '{') depth++;
    else if (b[i] === '}') { if (depth) depth--; else end = i + 1; }
  }
  const from = Math.max(0, start);
  return { seg: text.slice(from, end), bare: b.slice(from, end) };
}

/** Where code in bare matches re and the block's own text there starts with then (a literal, read unblanked).
 * @param {{ seg: string, bare: string }} block @param {string} re @param {RegExp} [then] */
const codeAt = ({ seg, bare }, re, then) => [...bare.matchAll(new RegExp(re, 'g'))]
  .filter((m) => !then || then.test(seg.slice(/** @type {number} */ (m.index))));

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
  for (const m of text.matchAll(NATIVE_NS)) {
    const [v, tag] = [m[1], m[2]];
    const block = blockAt(text, m.index);
    const set = (/** @type {string} */ name) => `(?<![.\\w$])${name}\\s*=(?![=>])`;
    const own = v && codeAt(block, set(v)).length === 1;
    const attr = new RegExp(`^${v}\\.setAttribute\\(\\s*['"\`]data-slot['"\`]`);
    const slot = own && (codeAt(block, `\\b${v}\\.dataset\\.slot\\s*=`).length
      || codeAt(block, `\\b${v}\\.setAttribute\\(`, attr).length);
    const put = own ? codeAt(block, `(?<![.\\w$])(\\w+)\\.(?:append|appendChild|prepend)\\([^)]*\\b${v}\\b`) : [];
    const ui = (/** @type {string} */ h) => new RegExp(`^${h}\\s*=[^;\\n]*createElement\\(\\s*['"\`]ui-`);
    const inPart = put.some(([, h]) => codeAt(block, set(h)).length === 1 && codeAt(block, set(h), ui(h)).length === 1);
    const at = `${at0(m.index)}: a native ${tag}`;
    if (!slot) out.push(`${at} made by createElementNS that is not a UI SDK slot`);
    else if (!inPart) out.push(`${at} slot made by createElementNS that is not put in a ui-* part`);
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
    /ui-button has no accessible name/, /slot that is not inside a ui-\* part/, /bad\.mjs:5: a native button/,
    /createElementNS that is not a UI SDK slot/, /createElementNS that is not put in a ui-\* part/,
    /^index\.html:\d+: a native button that is not a UI SDK slot/,
    /bad\.mjs:27: a native button slot made by createElementNS that is not put in a ui-\* part/,
    /bad\.mjs:29: a native button made by createElementNS that is not a UI SDK slot/],
  run(root) {
    const all = files(root).filter((p) => p.startsWith('src/') && /\.(m?js|html)$/.test(p));
    // the standalone page's own markup is chrome too: it is served at / and holds the header's controls
    const page = files(root).filter((p) => p === 'index.html');
    const list = [...all.filter((p) => /^src\/(chrome|element)\//.test(p)), ...page];
    const failures = list.flatMap((f) => lint(readFileSync(join(root, f), 'utf8'), f));
    failures.push(...srcEmpty(root, all));
    return { inputs: list.length, failures };
  },
};
