export const GMAIL_CLIP_LIMIT_BYTES = 102_400;
export const MAIL_STACK_WIDTH_PX = 600;

/** @typedef {{ tag: string, attrs: Map<string, string>, children: Part[], text?: string }} Part */
/** @typedef {{ selector: string, mode: 'base' | 'dark' | 'other', styles: string[][] }} Rule */
/** @typedef {import('../model/types.js').Finding & { client: string }} Finding */

const VOID = new Set(['br', 'hr', 'img', 'meta', 'link']);
const RAW = new Set(['style', 'title', 'script', 'textarea']);
const STRUCTURE = new Set(['table', 'tbody', 'tr']);
const CONTENT = new Set('a p span div strong em b i ul ol li blockquote h1 h2 h3 h4 h5 h6 br hr img #text'.split(' '));
const THEME_TOKEN = /^--(?:bark|ui)-[\w-]+$/;
const DARK_QUERY = /^@media\s+(?:screen\s+and\s+)?\(\s*prefers-color-scheme\s*:\s*dark\s*\)$/i;
const PAINT = /^(?:background|(?:[a-z-]+-)?color|fill|stroke)$/;

/** @param {string} tag @param {string} [text] @returns {Part} */
const part = (tag, text) => ({ tag, text, attrs: new Map(), children: [] });

function readAttributes(node, source) {
  const attribute = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gy;
  source = source.trimEnd();
  for (let at = 0; at < source.length; at = attribute.lastIndex) {
    if (VOID.has(node.tag) && /^\s*\/$/.test(source.slice(at))) return true;
    attribute.lastIndex = at;
    const match = attribute.exec(source);
    if (!match || node.attrs.has(match[1].toLowerCase())) return false;
    node.attrs.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '');
  }
  return true;
}

/** @returns {Part | undefined} */
function readHtml(html) {
  const token = new RegExp([
    String.raw`<!--([\s\S]*?)-->|<!doctype\s+html\s*>|<\/([a-z][\w:-]*)\s*>`,
    String.raw`<([a-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>|([^<]+)`,
  ].join('|'), 'giy');
  const root = part('#root');
  const stack = [root];
  let doctype = false;
  while (token.lastIndex < html.length) {
    const match = token.exec(html);
    if (!match) return;
    const [, comment, end, start, attrs, content] = match;
    const parent = stack[stack.length - 1];
    if (comment !== undefined) {
      if (/^\s*\[\s*(?:if|endif)\b/i.test(comment)) parent.children.push(part('#conditional', comment));
    } else if (end) {
      if (stack.length === 1 || parent.tag !== end.toLowerCase()) return;
      stack.pop();
    } else if (start) {
      const node = part(start.toLowerCase());
      if (!readAttributes(node, attrs)) return;
      parent.children.push(node);
      if (RAW.has(node.tag)) {
        const close = new RegExp(`</${node.tag}\\s*>`, 'gi');
        close.lastIndex = token.lastIndex;
        const stop = close.exec(html);
        if (!stop) return;
        node.text = html.slice(token.lastIndex, stop.index);
        token.lastIndex = close.lastIndex;
      } else if (!VOID.has(node.tag)) stack.push(node);
    } else if (content?.trim()) {
      parent.children.push(part('#text', content));
    } else if (content === undefined) {
      if (doctype || parent !== root || root.children.length) return;
      doctype = true;
    }
  }
  return stack.length === 1 ? root : undefined;
}

function splitMail(root) {
  const [first] = root.children;
  if (first?.tag === 'html') {
    const [head, body] = first.children;
    if (root.children.length !== 1 || first.children.length !== 2 || head?.tag !== 'head' || body?.tag !== 'body')
      return;
    return { head: head.children, body: body.children, bodyElement: body };
  }
  const start = root.children.findIndex(({ tag }) => tag !== 'meta' && tag !== 'style');
  if (start >= 0) return { head: root.children.slice(0, start), body: root.children.slice(start) };
}

function declarations(source = '') {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').split(';').flatMap((entry) => {
    const colon = entry.indexOf(':');
    if (colon < 0) return [];
    const name = entry.slice(0, colon).trim();
    const value = entry.slice(colon + 1).replace(/\s*!important\s*$/i, '').trim();
    return [[name.startsWith('--') ? name : name.toLowerCase(), value]];
  });
}

/** @param {string} css @param {Rule['mode']} [mode] @returns {Rule[] | undefined} */
function readRules(css, mode = 'base') {
  const rule = /([^{}]+)\{((?:[^{}]|\{[^{}]*\})*)\}/gy;
  const rules = [];
  css = css.trimEnd();
  for (let at = 0; at < css.length; at = rule.lastIndex) {
    rule.lastIndex = at;
    const match = rule.exec(css);
    if (!match) return;
    const selector = match[1].trim();
    if (mode === 'base' && /^@media\s/i.test(selector)) {
      const inner = readRules(match[2], DARK_QUERY.test(selector) ? 'dark' : 'other');
      if (!inner) return;
      for (const entry of inner) rules.push(entry);
    } else if (!selector || selector.startsWith('@') || /[{}]/.test(match[2])) return;
    else rules.push({ selector, mode, styles: declarations(match[2]) });
  }
  return rules;
}

function stylesheets(head) {
  const rules = [];
  for (const { tag, attrs, text } of head) {
    if (tag === 'link' && /\bstylesheet\b/i.test(attrs.get('rel'))) return;
    if (tag !== 'style') continue;
    if (attrs.has('media') || !/^text\/css$/i.test(attrs.get('type') ?? 'text/css')) return;
    const css = text.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
      (value) => value.startsWith('/') ? '' : '""');
    const sheet = readRules(css);
    if (!sheet) return;
    for (const rule of sheet) rules.push(rule);
  }
  return rules;
}

const only = (node, tag) => node?.children.length === 1 && node.children[0].tag === tag ? node.children[0] : null;
const cap = (value) => /^(?:[1-9]\d*)px$/i.test(value ?? '') && parseInt(value) <= MAIL_STACK_WIDTH_PX;

function safeOutlookWrap(body) {
  const [open, content, close] = body;
  if (body.length !== 3 || open.tag !== '#conditional' || content.tag !== 'table' || close.tag !== '#conditional')
    return false;
  const wrapper = /^\[if\s+mso\s*\]>([\s\S]*)<!\[endif\]$/i;
  const start = wrapper.exec(open.text);
  const end = wrapper.exec(close.text);
  if (!start || !end) return false;
  const table = only(readHtml(start[1] + '<mail-content></mail-content>' + end[1]), 'table');
  const row = only(only(table, 'tbody') ?? table, 'tr');
  const cell = only(row, 'td');
  const width = table?.attrs.get('width');
  return Boolean(width && cap(`${width}px`) && only(cell, 'mail-content') &&
    [table, row, cell].every(({ attrs }) => !attrs.has('colspan') && !attrs.has('rowspan') && !attrs.has('style')) &&
    !row.attrs.has('width') && !cell.attrs.has('width'));
}

// The button (mail-markup.js)
const button = (node) => node.tag === 'table' && !!only(only(only(node, 'tr'), 'td'), 'a');
const fluid = (width) => /^(?:\d{1,2}(?:\.\d+)?|100(?:\.0+)?)%$/.test(width);

function safeDimensions(styles) {
  return styles.every(([name, value]) => {
    if (name === 'width') return value === 'auto' || fluid(value);
    if (name === 'max-width') return fluid(value) || cap(value);
    if (name === 'min-width') return /^(?:auto|0(?:px|%)?)$/.test(value);
    if (name === 'white-space') return /^(?:normal|pre-wrap|pre-line|break-spaces)$/.test(value);
    if (name === 'display') return /^(?:block|inline|inline-block|table|table-row|table-cell)$/.test(value);
    if (name === 'position') return /^(?:static|relative)$/.test(value);
    if (name === 'float') return value === 'none';
    return !/^(?:columns?|column-width|(?:min-|max-)?inline-size)$/.test(name);
  });
}

function safeStack(body, bodyElement, rules) {
  const [table, extra] = body.filter(({ tag }) => tag !== '#conditional');
  if (extra || table?.tag !== 'table' || !rules) return false;
  const style = declarations(table.attrs.get('style'));
  const width = table.attrs.get('width');
  const widths = style.filter(([name]) => name === 'width').map(([, value]) => value);
  if (width !== undefined) widths.push(width);
  const caps = style.filter(([name]) => name === 'max-width');
  if (!widths.length || !widths.every((value) => value === '100%') ||
    !caps.length || !caps.every(([, value]) => cap(value))) return false;
  const rows = (only(table, 'tbody') ?? table).children;
  if (!rows.length || rows.some((row) => row.tag !== 'tr' || !only(row, 'td'))) return false;
  if (!safeDimensions(declarations(bodyElement?.attrs.get('style')))) return false;
  const pending = [table];
  while (pending.length) {
    const node = pending.pop();
    const { tag, attrs, children } = node;
    const inline = declarations(attrs.get('style'));
    if (attrs.has('nowrap') || attrs.has('colspan') || attrs.has('rowspan') || !safeDimensions(inline)) return false;
    if (tag === 'img' && !inline.some(([name, value]) => name === 'max-width' && value === '100%')) return false;
    if (node !== table && tag !== 'img' && attrs.has('width') && !fluid(attrs.get('width'))) return false;
    for (const child of children) {
      if (!STRUCTURE.has(tag) && !CONTENT.has(child.tag) && !(tag === 'td' && button(child))) return false;
      pending.push(child);
    }
  }
  return rules.every(({ styles }) => safeDimensions(styles));
}

const tokenRef = (value) => /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
const pair = (paints) => paints.some(([name]) => name === 'color') &&
  paints.some(([name]) => name === 'background-color' || name === 'background');
const SWATCH = /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8}|(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch))\([\d.,%+\s/-]+\))$/i;

function safeDarkMode(head, rules) {
  const schemes = head.filter(({ tag, attrs }) =>
    tag === 'meta' && attrs.get('name')?.toLowerCase() === 'color-scheme');
  const scheme = schemes[0]?.attrs.get('content')?.trim() ?? '';
  if (schemes.length !== 1 || !/^(?:light\s+dark|dark\s+light)$/i.test(scheme) || !rules) return false;
  const base = new Map();
  const overrides = new Map();
  for (const { selector, mode, styles } of rules) {
    if (selector !== ':root' || mode === 'other') continue;
    const target = mode === 'dark' ? overrides : base;
    for (const [name, value] of styles) if (THEME_TOKEN.test(name)) target.set(name, value);
  }
  const tokens = new Map([...base, ...overrides]);
  let paired = false;
  for (const { mode, styles } of rules) {
    if (mode !== 'dark') continue;
    const paints = styles.filter(([name]) => PAINT.test(name));
    if (paints.some(([, value]) => !SWATCH.test(tokens.get(tokenRef(value))))) return false;
    paired ||= pair(paints);
  }
  return paired || rules.some(({ mode, styles }) => {
    if (mode !== 'base') return false;
    const paints = styles.filter(([name]) => PAINT.test(name));
    return pair(paints) && paints.every(([, value]) => {
      const name = tokenRef(value);
      return SWATCH.test(base.get(name)) && SWATCH.test(overrides.get(name));
    });
  });
}

/** Inspect balanced Tier-1 mail HTML. Dark overrides use in-message root tokens.
 * @param {unknown} html
 */
export function analyzeMailCompatibility(html) {
  /** @type {Finding[]} */
  const findings = [];
  const bytes = typeof html === 'string' ? new TextEncoder().encode(html).length : null;
  const limitBytes = GMAIL_CLIP_LIMIT_BYTES;
  const gmail = bytes === null ? null :
    { bytes, limitBytes, remainingBytes: limitBytes - bytes, clipped: bytes > limitBytes };
  const root = typeof html === 'string' && readHtml(html);
  const mail = root && splitMail(root);
  const report = (client, code, path, message) => findings.push({ client, code, path, message });
  if (!mail) report('all', 'mail-html', 'html', 'Expected Tier-1 email HTML');
  if (gmail?.clipped) report('gmail', 'gmail-clip', 'html',
    `HTML exceeds the Gmail clip budget by ${-gmail.remainingBytes} UTF-8 bytes`);
  if (mail) {
    const rules = stylesheets(mail.head);
    if (!safeOutlookWrap(mail.body)) report('outlook', 'outlook-mso-wrap', 'html.body',
      'Wrap the mail in a fixed-width MSO table with one cell');
    if (!safeDarkMode(mail.head, rules)) report('apple-mail', 'apple-mail-dark-tokens', 'html.head',
      'Declare both schemes and use paired dark-mode tokens');
    if (!safeStack(mail.body, mail.bodyElement, rules)) report('all', 'mail-safe-stack', 'html.body',
      `Use a fluid single-cell stack capped at ${MAIL_STACK_WIDTH_PX}px`);
  }
  return { ok: findings.length === 0, gmail, findings };
}
