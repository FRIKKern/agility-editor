import { fieldPath, isRecord } from '../model/binding.js';

/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {import('../model/binding.js').DocValues} Data */
/** @typedef {{ field: { name: string }, placeholder: boolean, value?: unknown }} BoundField */
/** @typedef {{
 *   id: string, type: string, sourceType?: string, content: Data, fallback?: Data,
 *   intent?: { boundFieldRefs?: string[] }, boundFields?: BoundField[]
 * }} MailNode */
/** @typedef {{ id: string, boundFieldRefs: string[] }} MailEntry */
/** @typedef {{ entries: MailEntry[] }} MailSpec */

const OPEN = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"' +
  ' style="width: 100%; max-width: 600px;"><tbody>';
const CLOSE = '</tbody></table>';
const END_ROW = '</td></tr>';
const IMAGE_STYLE = ' style="display: block; max-width: 100%; height: auto;"';
const ENTITY = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' };
const CHAR = new Map(Object.entries(ENTITY).map(([char, entity]) => [entity, char]));
const ESCAPED = String.raw`(?:[^<>&"'\r\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|&(?:lt|gt|amp|quot|#39|#13);)*`;
// Match only complete tokens from the serializer. Every character must belong to the table grammar.
const ROW = new RegExp(`<tr><td data-block-id="(${ESCAPED})">`, 'y');
const REF = /<span data-field-ref="([a-zA-Z0-9_.-]+)"><\/span>/y;
const CONTENT = new RegExp([
  String.raw`<(?<tag>h[1-6]|p)>(?<text>${ESCAPED})</\k<tag>>`,
  `<a href="(?<href>${ESCAPED})">${ESCAPED}</a>`,
  `<img src="(?<src>${ESCAPED})" alt="(?<alt>${ESCAPED})"${IMAGE_STYLE}>`,
].join('|'), 'y');

/** @param {string} value */
const escape = (value) => value.replace(/[<>&"'\r]/g, (char) => ENTITY[char]);
/** @param {string} value */
const decode = (value) => value.replace(/&(?:lt|gt|amp|quot|#39|#13);/g, (entity) => CHAR.get(entity));
/** @param {unknown} value @returns {value is string} */
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}]/u.test(value);
const record = (value) => isRecord(value) ? value : {};

/** @param {string} code @param {string} message @returns {never} */
function refuse(code, message) {
  throw Object.assign(new TypeError(message), { code });
}

function plain(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return value.map(plain).join('');
  if (isRecord(value)) {
    if (Array.isArray(value.blocks)) return value.blocks.map(plain).join('\n');
    if (value.text !== undefined || value.content !== undefined) return plain(value.text ?? value.content);
  }
  return refuse('mail-text', 'expected plain text or text-bearing content');
}

const paragraph = (value) => `<p>${escape(plain(value))}</p>`;
const optionalParagraph = (value) => value == null ? '' : paragraph(value);

/** @param {unknown} value @param {unknown} [level] */
function heading(value, level = 2) {
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 6)
    refuse('mail-heading', 'heading level must be from 1 to 6');
  return `<h${level}>${escape(plain(value))}</h${level}>`;
}

function urlAttribute(value) {
  if (typeof value !== 'string') return refuse('mail-url', 'expected a URL string');
  return escape(value);
}

/** @param {Data} media */
function image({ src, alt, caption }) {
  if (!visible(alt)) refuse('mail-alt', 'a figure needs nonempty alt text');
  const media = src == null ? paragraph(alt) : `<img src="${urlAttribute(src)}" alt="${escape(alt)}"${IMAGE_STYLE}>`;
  return media + optionalParagraph(caption);
}

/** @param {Data} link */
function action({ href, label }) {
  return `<a href="${urlAttribute(href)}">${escape(plain(label))}</a>`;
}

/** @param {Data} content @param {unknown} [value] */
function card(content, value) {
  const { title, body, media, action: link } = record(content.slots);
  const name = value ?? content.heading ?? content.title ?? title;
  const picture = record(content.media ?? media);
  const call = record(content.action ?? link);
  return (name == null ? '' : heading(name, content.level ?? 2))
    + optionalParagraph(content.text ?? content.body ?? content.content ?? body)
    + (Object.keys(picture).length ? image(picture) : '')
    + (Object.keys(call).length ? action(call) : '');
}

/** @param {MailNode} node @param {unknown} value */
function renderContent(node, value) {
  const { content } = node;
  switch (node.sourceType ?? node.type) {
    case 'heading':
      return heading(value ?? content.heading ?? content.text ?? content.content ?? content.label, content.level ?? 2);
    case 'figure':
    case 'image': {
      const child = record(content.child);
      const media = record(value);
      return image({
        src: (typeof value === 'string' ? value : media.src) ?? content.src ?? child.src ?? node.fallback?.src,
        alt: media.alt ?? content.alt ?? child.alt ?? node.fallback?.alt,
        caption: content.caption ?? child.caption ?? node.fallback?.caption,
      });
    }
    case 'action':
    case 'link':
    case 'button': return action({ href: value ?? content.href, label: content.label ?? content.text });
    case 'card':
    case 'hero': return card(content, value);
    case 'cards': return Array.isArray(content.items) ? content.items.map((item) => card(record(item))).join('')
      : card(content);
    case 'field-bound':
      return paragraph(value ?? content.text ?? content.content);
    case 'quote':
      return paragraph(value ?? content.text ?? content.content) + optionalParagraph(content.attribution);
    case 'body':
    case 'paragraph':
    case 'text':
    case 'rich-text':
    case 'callout':
      return optionalParagraph(content.title) +
        paragraph(value ?? content.text ?? content.content ?? record(content.slots).body);
    default: return refuse('mail-node', 'unsupported mail node type');
  }
}

/** @param {MailNode} node */
function renderRow(node) {
  if (!visible(node?.id) || !isRecord(node.content)) refuse('mail-node', 'a mail node needs an id and content data');
  const { id, content, intent, boundFields = [] } = node;
  const child = record(content.child);
  const binding = record(content.binding ?? child.binding);
  const fields = boundFields.map(({ field }) => field.name);
  const refs = new Set([...fields, ...(intent?.boundFieldRefs ?? [])]);
  if (content.binding !== undefined || child.binding !== undefined) {
    if (!fieldPath(binding.field)) refuse('mail-field-ref', 'expected a valid Document Field path');
    refs.add(/** @type {string} */ (binding.field));
  }
  const markers = [...refs].map((ref) => {
    if (!fieldPath(ref)) refuse('mail-field-ref', 'expected a valid Document Field path');
    return `<span data-field-ref="${escape(ref)}"></span>`;
  }).join('');
  const field = binding.field === undefined && (node.sourceType ?? node.type) === 'field-bound'
    ? boundFields[0] : boundFields.find(({ field }) => field.name === binding.field);
  const value = (field?.placeholder ? undefined : field?.value) ?? binding.fallback;
  return `<tr><td data-block-id="${escape(id)}">${markers}${renderContent(node, value)}${END_ROW}`;
}

/** Serialize flattened mail transform nodes in their supplied order. Invalid content throws before HTML is returned.
 * @param {MailNode[]} mailNodes @param {{ expectedSpec?: MailSpec }} [opts] @returns {string}
 */
export function renderMailHtml(mailNodes, opts = {}) {
  if (!Array.isArray(mailNodes) || !mailNodes.length) refuse('mail-empty', 'expected at least one mail node');
  const html = OPEN + Array.from(mailNodes, renderRow).join('') + CLOSE;
  const { findings } = validateMailHtml(html, opts.expectedSpec);
  if (findings.length) throw Object.assign(new TypeError(findings[0].message), { code: findings[0].code, findings });
  return html;
}

/** @param {string} url @param {boolean} link */
function safeUrl(url, link) {
  if (!url || /[\s\\\x00-\x1f\x7f-\x9f]/u.test(url) || url.startsWith('//')) return false;
  if (/^https?:\/\//i.test(url)) return URL.canParse(url);
  if (link && /^(?:mailto|tel):[^:]/i.test(url)) return URL.canParse(url);
  return !/^[^/?#]*:/.test(url);
}

function match(pattern, html, at) {
  pattern.lastIndex = at;
  return pattern.exec(html);
}

/** @param {unknown} spec */
function expectedEntries(spec) {
  if (!isRecord(spec) || !Array.isArray(spec.entries) || !spec.entries.length) return;
  const entries = new Map();
  for (const entry of spec.entries) {
    if (!isRecord(entry) || !visible(entry.id) || entries.has(entry.id) || !Array.isArray(entry.boundFieldRefs)) return;
    const refs = new Set(entry.boundFieldRefs);
    if ([...refs].some((ref) => !fieldPath(ref)) || refs.size !== entry.boundFieldRefs.length) return;
    entries.set(entry.id, refs);
  }
  return entries;
}

/** @param {string} code @param {string} path @param {string} message @returns {{ ok: boolean, findings: Finding[] }} */
function invalid(code, path, message) {
  return { ok: false, findings: [{ code, path, message }] };
}

/** Validate the renderer's allowed markup and, when supplied, the transform ledger's block order and field markers.
 * @param {unknown} html @param {MailSpec} [expectedSpec] @returns {{ ok: boolean, findings: Finding[] }}
 */
export function validateMailHtml(html, expectedSpec) {
  const malformed = () => invalid('mail-markup', 'html', 'expected a single-column Tier-1 mail table');
  if (typeof html !== 'string' || !html.startsWith(OPEN) || !html.endsWith(CLOSE)) return malformed();
  const expected = expectedSpec === undefined ? undefined : expectedEntries(expectedSpec);
  if (expectedSpec !== undefined && !expected) return invalid('mail-spec', 'entries', 'expected a mail ledger');
  const order = expected && [...expected.keys()];
  const seen = new Set();
  /** @type {Finding[]} */ const findings = [];
  let at = OPEN.length;
  while (at < html.length - CLOSE.length) {
    const row = match(ROW, html, at);
    if (!row) return malformed();
    const id = decode(row[1]);
    const path = `rows[${seen.size}]`;
    if (!visible(id) || seen.has(id) || (order && order[seen.size] !== id))
      return invalid('mail-block-id', path, 'expected a unique block id in ledger order');
    seen.add(id);
    at += row[0].length;
    const refs = new Set();
    for (let ref; (ref = match(REF, html, at)); at += ref[0].length) {
      if (!fieldPath(ref[1]) || refs.has(ref[1]))
        return invalid('mail-field-ref', path, 'expected unique Document Field paths for the block');
      refs.add(ref[1]);
    }
    const wanted = expected?.get(id);
    if (wanted && (wanted.size !== refs.size || [...wanted].some((ref) => !refs.has(ref))))
      return invalid('mail-field-ref', path, 'the block field markers differ from the expected Document Fields');

    const contentStart = at;
    for (let token; (token = match(CONTENT, html, at)); at += token[0].length) {
      const { tag, text, href, src, alt } = token.groups;
      if (tag?.startsWith('h') && !visible(decode(text)))
        return invalid('mail-heading', path, 'a heading needs nonempty text');
      if (src !== undefined && !visible(decode(alt)))
        return invalid('mail-alt', path, 'a figure needs nonempty alt text');
      const url = decode(href ?? src ?? '');
      if ((href !== undefined || src !== undefined) && !safeUrl(url, href !== undefined))
        return invalid('mail-url', path, 'the URL is outside the allowed mail URL schemes');
      // This table grammar emits neither id nor name targets. A data-block-id is only metadata.
      if (href !== undefined && url.startsWith('#'))
        findings.push({ code: 'broken-anchor', path, message: 'This link has no anchor target' });
    }
    if (at === contentStart || !html.startsWith(END_ROW, at)) return malformed();
    at += END_ROW.length;
  }
  if (!seen.size || at !== html.length - CLOSE.length) return malformed();
  if (expected && expected.size !== seen.size)
    return invalid('mail-block-id', 'entries', 'expected every block in the mail ledger');
  return { ok: findings.length === 0, findings };
}
