import { acceptsFieldValue, fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';

const TARGETS = /** @type {const} */ (['email', 'tui']);
const EMBED = /^(?:(?:interactive-|rich-)?embed|iframe)$/;
const MEDIA = /^(?:image|figure|media|video|audio)$/;
const MODES = new Map([['string', 'text'], ['text', 'text'], ['portableDoc', 'rich'], ['image', 'media'],
  ['url', 'link'], ['boolean', 'value'], ['number', 'value']]);

/** @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

const plain = (value) => !Array.isArray(value) && isDataRecord(value);
const own = (value, key) => value == null ? undefined : Object.getOwnPropertyDescriptor(value, key)?.value;
const record = (value, path) => plain(value) ? value : invalid(path, 'not a record');
const rows = (value, path) => Array.isArray(value) ? value : invalid(path, 'expected array');
/** @param {unknown} value @returns {value is string} */
const visible = (value) => typeof value === 'string' && /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(value);

/** @param {unknown} value @returns {any} */
function snapshot(value, path, parents = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  const list = Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype;
  if ((!list && !plain(value)) || parents.has(value) || parents.size >= 128) invalid(path, 'invalid data');
  const data = /** @type {object} */ (value), length = list && own(data, 'length');
  if (length && !Object.hasOwn(data, length - 1)) invalid(path, 'sparse array');
  const keys = Reflect.ownKeys(data);
  if (list && (keys.pop() !== 'length' || keys.length !== length)) invalid(path, 'sparse array');
  if (!list) keys.sort();
  parents.add(value);
  const copy = list ? [] : {};
  for (const [index, key] of keys.entries()) {
    const slot = Object.getOwnPropertyDescriptor(data, key);
    if (typeof key !== 'string' || !slot?.enumerable || !Object.hasOwn(slot, 'value') ||
      (list && key !== String(index))) invalid(path, 'enumerable data required');
    Object.defineProperty(copy, key, { value: snapshot(slot.value, path + '.' + key, parents), enumerable: true });
  }
  parents.delete(value);
  return Object.freeze(copy);
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) ? !Array.isArray(b) : !plain(a) || !plain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => same(own(a, key), own(b, key)));
}

function target(value) {
  const id = normalizeSurfaceId(value);
  return id === 'web' ? invalid('surface', 'web') : id;
}

function targets(options) {
  const list = own(input(options, 'options'), 'surfaces');
  if (list === undefined) return TARGETS;
  const ids = new Set(rows(list, 'options').map(target));
  if (!ids.size || list.length !== ids.size) invalid('options', 'distinct targets');
  return TARGETS.filter((id) => ids.has(id));
}

const input = (value, path = 'docState') => record(snapshot(value, path), path);

function source(state) {
  const surfaces = record(own(state, 'surfaces') ?? {}, 'surfaces');
  if (Object.hasOwn(surfaces, 'mail') && Object.hasOwn(surfaces, 'email')) invalid('surfaces', 'mail/email conflict');
  const web = own(surfaces, 'web') ?? own(state, 'section') ?? state;
  const doc = own(state, 'doc'), schema = own(state, 'schema'), fields = new Map();
  for (const row of rows(own(schema ?? doc, 'fields') ?? [], 'fields')) {
    const name = own(row, 'name'), type = own(row, 'type'), parts = fieldPath(name), mode = MODES.get(type);
    if (!parts || !mode || fields.has(name)) invalid('fields', 'invalid');
    fields.set(name, { type, mode, value: schema ? parts.reduce(own, doc) : own(row, 'value') });
  }
  const bindings = new Map();
  for (const route of rows(own(state, 'bindings') ?? [], 'bindings')) {
    const id = own(route, 'elementId');
    if (!visible(id)) invalid('bindings', 'invalid');
    if (!bindings.has(id)) bindings.set(id, []);
    bindings.get(id).push(route);
  }
  return { web, fields, bindings };
}

const safeUrl = (url) => typeof url === 'string' && acceptsFieldValue('url', url) &&
  !/[\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(url) && !url.startsWith('//') &&
  (!/^https?:/i.test(url) || /^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(url));

function captionText(value) {
  if (!plain(value)) return typeof value === 'string' ? value : '';
  const blocks = own(value, 'blocks');
  if (Array.isArray(blocks)) return blocks.map(captionText).join('\n');
  return captionText(own(value, 'text') ?? own(value, 'content'));
}

const defined = (record) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));

function lower(state, surface, audit = false) {
  const { web, fields, bindings } = source(state), seen = new Set(), changes = [];
  const findings = [];
  const report = (code, path, message) => findings.push({ code, path, message });
  const descend = (children, path) => rows(children, path).map((block, i) => visit(block, `${path}[${i}]`));

  function visit(value, path) {
    const block = record(value, path), id = own(block, 'id'), type = own(block, 'type');
    if (!visible(id) || !visible(type) || seen.has(id)) invalid(path, 'invalid block');
    seen.add(id);
    const slots = record(own(block, 'slots') ?? {}, path);
    const columns = own(block, 'columns');
    const frames = Object.values(own(own(block, 'layout'), 'frames') ?? {});
    const stack = columns !== undefined || /^(?:multi-column|columns?)$/.test(type) ||
      (type === 'section' && frames.some((f) => own(f, 'cols') > 1));
    const kind = EMBED.test(type) || own(block, 'interactive') === true ? 'link'
      : MEDIA.test(type) ? 'alt-text' : stack ? 'stack' : null;
    if (kind) changes.push({ blockId: id, kind });

    const projected = new Map(Object.entries(slots)), bound = new Set();
    const readSlot = (name) => projected.get(name) ?? own(block, name);
    function bind(binding, slot) {
      const field = fields.get(own(binding, 'field')), mode = field?.mode;
      if (slot === undefined) slot = mode === 'link' ? 'action' : mode === 'media' ? 'media' : 'body';
      if (fieldPath(slot)?.length !== 1 || ['items', 'blocks', 'columns'].includes(slot) || bound.has(slot))
        return report('binding-slot', path, 'bad slot');
      const backup = own(binding, 'fallback'), declared = own(binding, 'mode');
      if (!mode || (declared !== undefined && declared !== mode) || (backup != null && typeof backup !== 'string'))
        return report('binding-field', path, 'invalid binding');
      const live = field.value, prior = readSlot(slot);
      if (live != null && !acceptsFieldValue(field.type, live)) report('binding-value', path, 'invalid value');
      if (mode === 'link' || mode === 'media') checkUrls(plain(live) ? own(live, 'src') : live, backup);
      projected.set(slot, defined({ ...prior, binding, value: live ?? backup ?? own(prior, 'value') }));
      bound.add(slot);
    }
    function checkUrls(...urls) {
      if (urls.some((url) => url != null && !safeUrl(url))) report('fallback-url', path, 'unsafe URL');
    }
    for (const [name, slot] of Object.entries({ items: own(block, 'items'), ...slots }))
      if (own(slot, 'binding') !== undefined) bind(own(slot, 'binding'), name);
    if (Object.hasOwn(block, 'binding')) bind(own(block, 'binding'), undefined);
    for (const route of bindings.get(id) ?? []) bind(defined({ field: own(route, 'field'), mode: own(route, 'mode'),
      fallback: own(route, 'fallback') }), own(route, 'slot'));

    const nested = own(block, 'blocks'), items = kind === 'stack' ? readSlot('items') : undefined;
    if ([nested, columns, items].filter((list) => list !== undefined).length > 1)
      report('fallback-stack', path, 'ambiguous');
    const children = columns === undefined ? nested ?? items : rows(columns, path)
      .flatMap((column) => rows(own(column, 'blocks'), path));
    const lowered = children === undefined ? undefined : descend(children, path + '.blocks');
    const action = readSlot('action') ?? readSlot('cta'), media = readSlot('media'), content = own(block, 'content');
    const authored = [block, action, media, content, own(block, 'child')];
    const read = (key) => authored.map((value) => own(value, key)).find((value) => value != null);
    for (const item of authored) checkUrls(own(item, 'href'), own(item, 'src'), own(item, 'url'));
    const asset = own(media, 'value') ?? (kind === 'alt-text' && typeof content === 'string' ? content : null);
    checkUrls(own(action, 'value'), plain(asset) ? own(asset, 'src') : asset);
    if (!kind) return lowered ? { ...block, blocks: lowered } : block;

    projected.delete('items');
    const meta = defined({ id, fallback: { kind }, slots: projected.size ? Object.fromEntries(projected) : undefined,
      intent: own(block, 'intent'), boundFieldRefs: own(block, 'boundFieldRefs') });
    if (kind === 'stack') {
      if (!lowered?.length) report('fallback-stack', path, 'empty');
      return { ...meta, type: 'section', blocks: lowered };
    }
    if (lowered?.length) report('fallback-children', path, 'has children');
    if (kind === 'link') {
      const href = own(action, 'value') ?? read('href') ?? read('url') ?? read('src') ?? content;
      if (!safeUrl(href)) report('fallback-link', path, 'unsafe link');
      const title = readSlot('title');
      const label = [own(title, 'value'), title, read('label'), read('title'), href].find(visible);
      const text = label === href ? href : `${label}\n${href}`;
      return { ...meta, type: 'link', href, label, ...(surface === 'tui' && { title: text }) };
    }
    const alt = [own(own(media, 'value'), 'alt'), read('alt')].find(visible);
    const caption = own(readSlot('caption'), 'value') ?? read('caption') ?? readSlot('caption');
    const text = [...new Set([alt, captionText(caption)].filter(visible))].join('\n');
    if (!text && own(block, 'decorative') !== true) report('fallback-alt', path, 'missing alt');
    return { ...meta, type: 'paragraph', text, ...(surface === 'tui' && { title: text }),
      fallback: defined({ kind, alt, caption }) };
  }

  const blocks = descend(own(web, 'blocks'), 'web');
  if (!blocks.length) report('fallback-empty', 'web', 'empty');
  for (const id of bindings.keys()) if (!seen.has(id)) report('binding-element', 'bindings', 'unknown ID');
  const ok = !findings.length;
  return snapshot({ surface, ok, changes, findings, ...(!audit && { projection: ok ? { blocks } : null }) }, 'plan');
}

export function planSurfaceFallbacks(docState, surfaceId, options = {}) {
  const surface = target(surfaceId);
  if (!targets(options).includes(surface)) invalid('options', 'excluded');
  const before = input(docState);
  return Object.freeze({ ...lower(before, surface), before });
}

export function applySurfaceFallbacks(docState, plan) {
  const current = input(docState);
  const proposed = { ...input(plan, 'plan') };
  if (!same(current, own(proposed, 'before'))) invalid('plan', 'stale');
  delete proposed.before;
  const surface = target(own(proposed, 'surface')), next = lower(current, surface);
  if (!same(next, proposed) || !next.ok) invalid('plan', 'blocked or invalid plan');
  const surfaces = { ...own(current, 'surfaces') }, mail = own(surfaces, 'mail');
  delete surfaces.mail;
  return Object.freeze({ ...current, surfaces: Object.freeze({
    ...surfaces, ...(mail !== undefined && { email: mail }), [surface]: next.projection,
  }) });
}

export function auditFallbackCoverage(docState, options = {}) {
  const state = input(docState);
  const surfaces = Object.freeze(targets(options).map((id) => lower(state, id, true)));
  return Object.freeze({ ok: surfaces.every((row) => row.ok), surfaces });
}
