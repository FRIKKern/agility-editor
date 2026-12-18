// Links and anchors, read as own data once per (object, key) per call within a budget, built-ins taken at load:
// no getter, throwing trap, cycle, replaced built-in or planted setter changes a link, anchor or footnote.
import { fieldPath } from '../model/binding.js';

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const hasOwn = Object.hasOwn, ownKeys = Reflect.ownKeys, isArray = Array.isArray, isSafe = Number.isSafeInteger;
const MapOf = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const SetOf = Set, setHas = Set.prototype.has, setAdd = Set.prototype.add, setDelete = Set.prototype.delete;
const get = (map, key) => apply(mapGet, map, [key]), set = (map, key, value) => apply(mapSet, map, [key, value]);
const inSet = (set, key) => apply(setHas, set, [key]), add = (set, key) => apply(setAdd, set, [key]);
const exec = RegExp.prototype.exec, startsWith = String.prototype.startsWith, slice = String.prototype.slice;
const sort = Array.prototype.sort, JSONOf = JSON, stringify = JSON.stringify, URLOf = URL, canParse = URL.canParse;
const decode = decodeURIComponent, clone = structuredClone;
const call = (fn, ...args) => apply(fn, undefined, args);

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {{ slug: string, path: string, owner: string }} Anchor */
/** @typedef {{ anchors: Anchor[], links: { href: string, path: string, owner: string }[] }} LinkGraph */
/** @typedef {import('../model/types.js').Finding & { severity: 'error' | 'warning' }} LinkFinding */
/** @typedef {{ number: number, href: string, paths: string[], target?: Anchor }} Footnote */

const CONTENT = [
  'sections', 'blocks', 'heading', 'title', 'text', 'content', 'inline', 'runs', 'marks', 'children',
  'body', 'child', 'caption', 'items', 'rows', 'cells', 'slots',
];
const HREFS = ['href', 'url', 'content', 'text'];
const BAD_URL = /[\s\\\x00-\x1f\x7f-\x9f]/u, NOT_SLUG = /[\s\x00-\x1f\x7f-\x9f]/u;
const NAME = /^[a-zA-Z_][a-zA-Z0-9_-]*$/, WEB = /^(?:https?:\/\/|mailto:[^:]|tel:[^:])/i, SCHEME = /^[^/?#]*:/;
const BUDGET = 1 << 20, MAX_LIST = 65535, DEPTH = 512, KEYS = Symbol(), NONE = { __proto__: null };

const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
const isList = (value) => { try { return call(isArray, value); } catch { return false; } };
const decoded = (text) => { try { return call(decode, text); } catch { return text; } };

// Appends as data, past any Array.prototype setter, to MAX_LIST items.
const put = (list, value, at = list.length) => at < MAX_LIST
  && call(define, list, at, { __proto__: null, value, writable: true, enumerable: true, configurable: true });

// Each read, cached or not, key, item and visit spends budget before a trap can run.
function reader() {
  const seen = new MapOf();
  let left = BUDGET;
  const spend = () => left > 0 && (left -= 1, true);
  const fieldsOf = (object, made = { __proto__: null }) => get(seen, object) ?? (set(seen, object, made), made);
  function entry(object, key, fields = fieldsOf(object)) {
    if (key in fields) return fields[key];
    let found;
    try { found = call(describe, object, key); } catch {}
    return (fields[key] = found && call(hasOwn, found, 'value') ? found : NONE);
  }
  const read = (object, key) => spend() && object !== null && typeof object === 'object'
    ? entry(object, key).value : undefined;
  function names(object) {
    const fields = fieldsOf(object);
    if (!spend()) return [];
    if (KEYS in fields) return fields[KEYS];
    const list = fields[KEYS] = [];
    let keys = [];
    try { keys = call(ownKeys, object); } catch {}
    const length = keys.length <= MAX_LIST ? keys.length : 0;
    for (let at = 0; at < length && spend(); at++) {
      if (typeof keys[at] === 'string' && entry(object, keys[at], fields).enumerable) put(list, keys[at]);
    }
    apply(sort, list, []);
    return list;
  }
  const count = (list, length = isList(list) ? read(list, 'length') : 0) =>
    call(isSafe, length) && length >= 0 && length <= MAX_LIST ? length : 0;
  return { read, names, count, spend };
}

const isSlug = (value) => typeof value === 'string' && value !== '' && !matches(NOT_SLUG, value);

function member(path, key) {
  if (!matches(NAME, key)) return `${path}[${apply(stringify, JSONOf, [key])}]`;
  return path ? `${path}.${key}` : key;
}

/**
 * Extract a section, document or block list and its typed Document Fields. Bound URLs and PortableDocs appear at
 * each live block occurrence. Other URL and PortableDoc fields follow in schema order. Arrays keep reading order.
 * Paths address those occurrences in the block tree, or the original field under doc for unbound fields.
 * @param {unknown} tree @param {{ doc?: unknown, schema?: DocSchema }} [context] @returns {LinkGraph}
 */
export function extractLinkGraph(tree, context) {
  const { read, names, count, spend } = reader();
  const graph = { anchors: [], links: [] };
  const doc = read(context, 'doc'), list = read(read(context, 'schema'), 'fields');
  const fields = new MapOf(), order = [];
  for (let at = 0, length = count(list); at < length; at++) {
    const item = read(list, at), name = read(item, 'name'), type = read(item, 'type'), parts = fieldPath(name);
    if (!parts || get(fields, name) || (type !== 'url' && type !== 'portableDoc')) continue;
    let value = doc;
    for (let i = 0; i < parts.length; i++) value = isList(value) ? undefined : read(value, parts[i]);
    set(fields, name, { __proto__: null, type, value });
    put(order, name);
  }
  const used = new SetOf(), ancestors = new SetOf();
  let depth = 0;
  const anchor = (slug, path, owner) => isSlug(slug) && put(graph.anchors, { slug, path, owner });
  const link = (href, path, owner) => typeof href === 'string' && put(graph.links, { href, path, owner });
  function walk(node, path, owner, kind) {
    if (!spend() || node === null || typeof node !== 'object' || depth >= DEPTH || inSet(ancestors, node)) return;
    add(ancestors, node), depth += 1;
    if (isList(node)) {
      for (let i = 0, length = count(node); i < length && spend(); i++)
        walk(read(node, i), `${path}[${i}]`, owner, kind);
    } else if (kind === 'slots') {
      for (let i = 0, keys = names(node); i < keys.length && spend(); i++)
        walk(read(node, keys[i]), member(path, keys[i]), owner, 'block');
    } else {
      const type = read(node, 'type'), id = read(node, 'id'), binding = read(node, 'binding');
      const name = read(binding, 'field'), mode = read(binding, 'mode');
      const field = typeof name === 'string' ? get(fields, name) : undefined;
      const isLink = type === 'action' || type === 'button' || type === 'link' || mode === 'link';
      const boundLink = isLink && (mode === undefined || mode === 'link') && field?.type === 'url';
      const boundRich = (mode === undefined || mode === 'rich') && field?.type === 'portableDoc';
      const live = (boundLink || boundRich) ? field.value ?? read(binding, 'fallback') : undefined;
      if ((boundLink || boundRich) && field.value != null) add(used, name);
      const marked = type === 'blockref' ? undefined : read(node, 'anchor');
      if (kind === 'block' || isSlug(id) || type === 'anchor' || marked != null) owner = path;
      const nested = read(marked, 'slug');
      const slug = nested ?? marked ?? (type === 'anchor' ? read(node, 'slug') : undefined);
      const at = member(path, marked == null ? 'slug' : 'anchor');
      anchor(slug, nested == null ? at : member(at, 'slug'), owner);
      if (id !== slug) anchor(id, member(path, 'id'), owner);
      const markedHref = type === 'link' ? read(read(node, 'attrs'), 'href') : undefined;
      if (boundLink && live != null) link(live, member(path, 'href'), owner);
      else if (typeof markedHref === 'string') link(markedHref, member(member(path, 'attrs'), 'href'), owner);
      else {
        const end = !isLink ? 1 : type === 'action' && mode !== 'link' ? 2 : 4;
        let i = 0;
        while (i < end && read(node, HREFS[i]) == null) i++;
        if (i < end) link(read(node, HREFS[i]), member(path, HREFS[i]), owner);
      }
      link(read(node, 'cite'), member(path, 'cite'), owner);
      for (let i = 0; i < CONTENT.length; i++) {
        const key = CONTENT[i];
        if (live != null && (key === 'text' || (boundRich && key === 'heading') || (boundLink && key === 'content')))
          continue;
        const value = key === 'content' && boundRich && live != null ? live : read(node, key);
        const childKind = key === 'slots' ? 'slots' : key === 'blocks' || key === 'sections' ? 'block' : undefined;
        walk(value, member(path, key), owner, childKind);
      }
    }
    depth -= 1, apply(setDelete, ancestors, [node]);
  }
  walk(tree, '', '', 'block');
  for (let i = 0; i < order.length; i++) {
    const name = order[i], path = `doc.${name}`;
    if (inSet(used, name)) continue;
    const { type, value } = get(fields, name);
    if (type === 'url') link(value, path, path);
    else walk(value, path, path);
  }
  return graph;
}

function safeUrl(href) {
  if (typeof href !== 'string' || !href || matches(BAD_URL, href) || apply(startsWith, href, ['//'])) return false;
  return matches(WEB, href) ? apply(canParse, URLOf, [href]) : !matches(SCHEME, href);
}

// Anchors need a string slug, path and owner, links a string path; a non-string href is unsafe.
function inspect(graph) {
  const { read, count } = reader();
  const anchors = read(graph, 'anchors'), links = read(graph, 'links');
  const findings = [], targets = new MapOf(), notes = new MapOf(), list = [];
  for (let at = 0, length = count(anchors); at < length; at++) {
    const item = read(anchors, at), slug = read(item, 'slug'), path = read(item, 'path'), owner = read(item, 'owner');
    if (typeof slug !== 'string' || typeof path !== 'string' || typeof owner !== 'string') continue;
    const group = get(targets, slug);
    if (!group) set(targets, slug, [{ slug, path, owner }]);
    else {
      put(group, { slug, path, owner });
      put(findings, { code: 'duplicate-anchor', path, severity: 'error',
        message: `Anchor "${slug}" is also declared at ${group[0].path}` });
    }
  }
  for (let at = 0, length = count(links); at < length; at++) {
    const item = read(links, at), href = read(item, 'href'), path = read(item, 'path'), owner = read(item, 'owner');
    if (typeof path !== 'string') continue;
    if (!safeUrl(href)) {
      put(findings, { code: 'unsafe-url', path, severity: 'error', message: 'Use a safe link destination' });
      continue;
    }
    const fragment = apply(startsWith, href, ['#']) ? apply(slice, href, [1]) : undefined;
    const group = fragment === undefined ? undefined : get(targets, fragment) ?? get(targets, decoded(fragment));
    if (fragment !== undefined && group?.length !== 1) {
      const code = group ? 'ambiguous-anchor' : 'broken-anchor';
      const message = group ? 'This link matches multiple anchors' : 'This link has no anchor target';
      put(findings, { code, path, severity: 'error', message });
      continue;
    }
    const target = group?.[0];
    if (target && target.owner === owner)
      put(findings, { code: 'self-reference', path, severity: 'warning',
        message: 'This link points to its own block' });
    const key = target ? `#${target.slug}` : href;
    let note = get(notes, key);
    if (!note) {
      set(notes, key, note = { number: list.length + 1, href, paths: [], ...(target && { target }) });
      put(list, note);
    }
    put(note.paths, path);
  }
  return { findings, notes: list };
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
  const { notes } = inspect(graph), copy = () => /** @type {Footnote[]} */ (call(clone, notes));
  return { mail: copy(), tui: copy() };
}
