import { fieldPath } from '../model/binding.js';

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ slug: string, path: string, owner: string }} Anchor */
/** @typedef {{ href: string, path: string, owner: string }} Link */
/** @typedef {{ anchors: Anchor[], links: Link[] }} LinkGraph */
/** @typedef {Finding & { severity: 'error' | 'warning' }} LinkFinding */
/** @typedef {{ number: number, href: string, paths: string[], target?: Anchor }} Footnote */

const LINK_TYPES = new Set(['action', 'button', 'link']);
const CONTENT = [
  'sections', 'blocks', 'heading', 'title', 'text', 'content', 'inline', 'runs', 'marks', 'children',
  'body', 'child', 'caption', 'items', 'rows', 'cells', 'slots',
];
const FORBIDDEN_URL_CHARS = /[\s\\\x00-\x1f\x7f-\x9f]/u;

/** @param {unknown} value @param {string | number} key @returns {unknown} */
function own(value, key) {
  return value !== null && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** @param {unknown} value @returns {value is string} */
function isSlug(value) {
  return typeof value === 'string' && value !== '' && !/[\s\x00-\x1f\x7f-\x9f]/u.test(value);
}

/** @param {string} path @param {string} key */
function member(path, key) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(key)) return `${path}[${JSON.stringify(key)}]`;
  return path ? `${path}.${key}` : key;
}

/** @param {unknown} node @param {string} path @param {string} owner @param {unknown} type @param {Anchor[]} anchors */
function addAnchors(node, path, owner, type, anchors) {
  const id = own(node, 'id');
  const anchor = type === 'blockref' ? undefined : own(node, 'anchor');
  const nested = own(anchor, 'slug');
  const slug = nested ?? anchor ?? (type === 'anchor' ? own(node, 'slug') : undefined);
  if (isSlug(slug)) {
    const at = anchor == null ? member(path, 'slug') : member(path, 'anchor');
    anchors.push({ slug, path: nested == null ? at : member(at, 'slug'), owner });
  }
  if (isSlug(id) && id !== slug) anchors.push({ slug: id, path: member(path, 'id'), owner });
}

/**
 * Extract a section, document or block list and its typed Document Fields. Bound URLs and PortableDocs appear at
 * each live block occurrence. Other URL and PortableDoc fields follow in schema order. Arrays keep reading order.
 * Paths address those occurrences in the block tree, or the original field under doc for unbound fields.
 * @param {unknown} tree @param {{ doc?: unknown, schema?: DocSchema }} [context] @returns {LinkGraph}
 */
export function extractLinkGraph(tree, { doc = {}, schema } = {}) {
  /** @type {LinkGraph} */ const graph = { anchors: [], links: [] };
  /** @type {Map<string, { type: 'url' | 'portableDoc', value: unknown }>} */ const fields = new Map();
  for (const { name, type } of schema?.fields ?? []) {
    const parts = fieldPath(name);
    if (!parts || fields.has(name) || (type !== 'url' && type !== 'portableDoc')) continue;
    const value = parts.reduce((value, key) => Array.isArray(value) ? undefined : own(value, key), doc);
    fields.set(name, { type, value });
  }
  const used = new Set();
  const ancestors = new Set();

  /** @param {unknown} href @param {string} path @param {string} owner */
  function link(href, path, owner) {
    if (typeof href === 'string') graph.links.push({ href, path, owner });
  }

  /** @param {unknown} node @param {string} path @param {string} owner @param {'block' | 'slots'} [kind] */
  function walk(node, path, owner, kind) {
    if (node === null || typeof node !== 'object' || ancestors.has(node)) return;
    ancestors.add(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) walk(own(node, i), `${path}[${i}]`, owner, kind);
    } else if (kind === 'slots') {
      for (const key of Object.keys(node).sort()) walk(own(node, key), member(path, key), owner, 'block');
    } else {
      const type = own(node, 'type');
      const id = own(node, 'id');
      const binding = own(node, 'binding');
      const name = own(binding, 'field');
      const mode = own(binding, 'mode');
      const field = typeof name === 'string' ? fields.get(name) : undefined;
      const isLink = (typeof type === 'string' && LINK_TYPES.has(type)) || mode === 'link';
      const boundLink = isLink && (mode === undefined || mode === 'link') && field?.type === 'url';
      const boundRich = (mode === undefined || mode === 'rich') && field?.type === 'portableDoc';
      const live = (boundLink || boundRich) ? field.value ?? own(binding, 'fallback') : undefined;
      if ((boundLink || boundRich) && field.value != null) used.add(name);

      if (kind === 'block' || isSlug(id) || type === 'anchor' || (type !== 'blockref' && own(node, 'anchor') != null))
        owner = path;
      addAnchors(node, path, owner, type, graph.anchors);

      const markedHref = type === 'link' ? own(own(node, 'attrs'), 'href') : undefined;
      if (boundLink && live != null) link(live, member(path, 'href'), owner);
      else if (typeof markedHref === 'string') link(markedHref, member(member(path, 'attrs'), 'href'), owner);
      else {
        const keys = isLink ? ['href', 'url'] : ['href'];
        if (type === 'button' || type === 'link' || mode === 'link') keys.push('content', 'text');
        const key = keys.find((key) => own(node, key) != null);
        if (key !== undefined) link(own(node, key), member(path, key), owner);
      }
      link(own(node, 'cite'), member(path, 'cite'), owner);
      for (const key of CONTENT) {
        if (live != null && key === 'text') continue;
        if (boundRich && live != null && key === 'heading') continue;
        if (boundLink && live != null && key === 'content') continue;
        const value = key === 'content' && boundRich && live != null ? live : own(node, key);
        const childKind = key === 'slots' ? 'slots' : key === 'blocks' || key === 'sections' ? 'block' : undefined;
        walk(value, member(path, key), owner, childKind);
      }
    }
    ancestors.delete(node);
  }

  walk(tree, '', '', 'block');
  for (const [name, { type, value }] of fields) {
    if (used.has(name)) continue;
    const path = `doc.${name}`;
    if (type === 'url') link(value, path, path);
    else walk(value, path, path);
  }
  return graph;
}

/** @param {string} href */
function safeUrl(href) {
  if (!href || FORBIDDEN_URL_CHARS.test(href) || href.startsWith('//')) return false;
  if (/^(?:https?:\/\/|mailto:[^:]|tel:[^:])/i.test(href)) return URL.canParse(href);
  return !/^[^/?#]*:/.test(href);
}

/** @param {string} fragment */
function decodeFragment(fragment) {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/** @param {LinkGraph} graph */
function inspect({ anchors, links }) {
  /** @type {LinkFinding[]} */ const findings = [];
  /** @type {Map<string, Anchor[]>} */ const targets = new Map();
  /** @type {Map<string, Footnote>} */ const notes = new Map();
  for (const anchor of anchors) {
    const group = targets.get(anchor.slug);
    if (group) {
      group.push(anchor);
      findings.push({ code: 'duplicate-anchor', path: anchor.path, severity: 'error',
        message: `Anchor "${anchor.slug}" is also declared at ${group[0].path}` });
    } else targets.set(anchor.slug, [anchor]);
  }
  for (const { href, path, owner } of links) {
    if (!safeUrl(href)) {
      findings.push({ code: 'unsafe-url', path, severity: 'error', message: 'Use a safe link destination' });
      continue;
    }
    const fragment = href.startsWith('#') ? href.slice(1) : undefined;
    const group = fragment === undefined ? undefined : targets.get(fragment) ?? targets.get(decodeFragment(fragment));
    if (fragment !== undefined && group?.length !== 1) {
      const code = group ? 'ambiguous-anchor' : 'broken-anchor';
      const message = group ? 'This link matches multiple anchors' : 'This link has no anchor target';
      findings.push({ code, path, severity: 'error', message });
      continue;
    }
    const target = group?.[0];
    if (target && target.owner === owner) {
      findings.push({ code: 'self-reference', path, severity: 'warning',
        message: 'This link points to its own block' });
    }
    const key = target ? `#${target.slug}` : href;
    if (!notes.has(key)) notes.set(key, { number: notes.size + 1, href, paths: [], ...(target && { target }) });
    notes.get(key).paths.push(path);
  }
  return { findings, notes: [...notes.values()] };
}

/** @param {LinkGraph} graph @returns {LinkFinding[]} */
export function validateLinkGraph(graph) {
  return inspect(graph).findings;
}

/**
 * Mail and TUI share first-use numbering. Each row maps all occurrences to one destination, with a target path for
 * internal links. Links with errors have no footnote. Each table is independently editable by its consumer.
 * @param {LinkGraph} graph @returns {{ mail: Footnote[], tui: Footnote[] }}
 */
export function lowerLinkFootnotes(graph) {
  const { notes } = inspect(graph);
  return { mail: structuredClone(notes), tui: structuredClone(notes) };
}
