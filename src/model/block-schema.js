// Tier-1 authored blocks and their projection policies.
/** @typedef {(code: string, path: string) => void} Report */
/** @typedef {Record<string, unknown>} Data */

const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
const segment = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const common = 'id type role level landmark binding bindings blocks intent editable readOnly bindable'.split(' ');
const policy = (fallback = null) => Object.freeze({
  status: fallback === null ? 'native' : fallback ? 'degraded' : 'unsupported', fallback: fallback || null,
});
const native = policy();

/** @param {string} modes */
const slot = (modes, required = false) => Object.freeze({ modes: Object.freeze(modes.split(' ')), required });
const text = slot('text'), prose = slot('text rich'), media = slot('media'), link = slot('link');
const cardSlots = { title: text, body: prose, media, action: link };
const cardAttrs = 'title heading text body content media action slots.title slots.body slots.media slots.action';
const stack = { email: 'linear-stack', tui: 'linear-stack' };

/** @param {string} attrs @param {string[]} roles @param {{
 *   slots?: Record<string, ReturnType<typeof slot>>, primary?: string, level?: number, fixedLevel?: boolean,
 *   landmarks?: string[], children?: boolean, email?: string, tui?: string
 * }} [opts] */
function schema(attrs, roles, {
  slots = {}, primary, level = null, fixedLevel = false, landmarks = [], children = false, email, tui,
} = {}) {
  const names = Object.keys(slots);
  return Object.freeze({
    attributes: Object.freeze(attrs ? `label ${attrs}`.split(' ') : ['label']), roles: Object.freeze(roles),
    slots: Object.freeze(slots), primary: primary ?? (names.length === 1 ? names[0] : null),
    children, landmarks: Object.freeze(landmarks),
    heading: level === null ? null : Object.freeze({ level, max: fixedLevel ? level : 6 }),
    surfaces: Object.freeze({ web: native, email: policy(email), tui: policy(tui) }),
  });
}

const paragraph = schema('text content align', ['body', 'summary'], { slots: { content: prose } });
const actionAttrs = 'href text content priority size style';
const actionOptions = { slots: { href: link }, tui: 'text-link' };
const action = schema(actionAttrs, ['action'], actionOptions);
const imageAttrs = 'src alt width height decorative content';
const imageOptions = { slots: { src: media }, tui: 'alt-text' };

export const BLOCK_SCHEMAS = Object.freeze({
  heading: schema('heading text content align level', ['heading'], { slots: { content: text }, level: 2 }),
  paragraph,
  image: schema(imageAttrs, ['media'], imageOptions),
  cta: schema(actionAttrs, ['action'], { ...actionOptions, email: 'action' }),
  card: schema(cardAttrs, [], { ...stack, slots: cardSlots, level: 2 }),
  list: schema('items ordered start content', [], { email: 'text-list', tui: 'text-list' }),
  divider: schema('', ['divider'], { email: '' }),
  quote: schema('attribution cite text content', ['quote'], { slots: { content: prose }, email: 'paragraph' }),
  table: schema('caption headers rows', [], { email: '' }),
  embed: schema('src href title alt caption', ['media'], { email: 'text-link', tui: 'alt-text' }),
  section: schema('layout title', [], {
    ...stack, children: true, landmarks: ['main', 'complementary', 'form', 'region', 'search'],
  }),
  action,
  figure: schema(`${imageAttrs} caption child fit crop`, ['media'], imageOptions),
  callout: schema('title tone text content slots.body collapsed collapsible', ['callout'], {
    ...stack, slots: { body: prose },
  }),
  cards: schema('items slots.title slots.body slots.media slots.action', [], { ...stack, slots: cardSlots }),
  hero: schema(cardAttrs, ['hero'], {
    ...stack, slots: cardSlots, primary: 'title', level: 1, fixedLevel: true, landmarks: ['banner'],
  }),
  nav: schema('title', ['nav'], { children: true, landmarks: ['navigation'], email: 'linear-stack' }),
  footer: schema('title text content', ['footer'], {
    children: true, landmarks: ['contentinfo'], email: 'linear-stack',
  }),
  group: schema('title', [], { ...stack, children: true }),
  'field-bound': schema('text content fallback', ['body'], {
    slots: { content: slot('text rich media link value', true) },
  }),
  text: paragraph,
  'rich-text': schema('text content align', ['body'], { slots: { content: slot('rich') } }),
  link: action,
  button: action,
});

/** @param {unknown} value */
function surfaceId(value) {
  if (value === 'mail') return 'email';
  if (value === 'web' || value === 'email' || value === 'tui') return value;
}

export function getBlockSchema(type) {
  return typeof type === 'string' && Object.hasOwn(BLOCK_SCHEMAS, type) ? BLOCK_SCHEMAS[type] : undefined;
}

/** List native and degraded types in catalog order. */
export function listSupportedBlockTypes(surface = 'web') {
  const id = surfaceId(surface);
  return Object.freeze(id ? Object.keys(BLOCK_SCHEMAS).filter((type) =>
    BLOCK_SCHEMAS[type].surfaces[id].status !== 'unsupported') : []);
}

/** @param {unknown} value @returns {value is Data} */
function plain(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const dataEntry = (entry) => entry?.enumerable && Object.hasOwn(entry, 'value');
/** @returns {unknown} */
function own(record, key) {
  const entry = Object.getOwnPropertyDescriptor(record, key);
  return dataEntry(entry) ? entry.value : undefined;
}

/** Snapshot own JSON data before validation. @returns {unknown} */
function copyData(value, path, report, copies) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value;
  const array = Array.isArray(value);
  if (array ? Object.getPrototypeOf(value) !== Array.prototype : !plain(value))
    return report('block-data', path);
  if (copies.has(value)) return copies.get(value) ?? report('block-cycle', path);
  const keys = Reflect.ownKeys(value);
  const length = array ? Object.getOwnPropertyDescriptor(value, 'length')?.value : 0;
  if (array && keys.length !== length + 1) return report('block-array', path);
  if (keys.some((key) => typeof key !== 'string' || unsafe.has(key))) return report('block-key', path);
  copies.set(value, null);
  const copy = Object.freeze(array ? Array.from({ length }, (_, i) => read(String(i), `${path}[${i}]`))
    : Object.fromEntries(keys.sort().map((key) => [key, read(String(key), `${path}.${String(key)}`)])));
  copies.set(value, copy);
  return copy;

  function read(key, at) {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (!entry && array) return report('block-array', at);
    if (!dataEntry(entry)) return report('block-data', at);
    return copyData(entry.value, at, report, copies);
  }
}

/** @param {ReturnType<typeof schema>} spec @param {Report} report */
function bindings(node, spec, report) {
  const single = own(node, 'binding'), named = own(node, 'bindings');
  const seen = new Set();
  if (plain(named)) {
    for (const key of Object.keys(named)) check(key, own(named, key), `bindings.${key}`);
  } else if (named !== undefined) report('binding-shape', 'bindings');
  if (single !== undefined) check(spec.primary, single, 'binding');
  const intent = own(node, 'intent');
  const refs = plain(intent) && own(intent, 'boundFieldRefs');
  for (const [key, rule] of Object.entries(spec.slots)) {
    if (rule.required && !seen.has(key) && !(Array.isArray(refs) && refs.length && refs.every(fieldPath)))
      report('binding-required', `bindings.${key}`);
  }

  function check(key, value, at) {
    if (!Object.hasOwn(spec.slots, key)) return report('binding-slot', at);
    if (seen.has(key)) return report('binding-duplicate', at);
    seen.add(key);
    if (!plain(value)) return report('binding-shape', at);
    const field = own(value, 'field'), mode = own(value, 'mode'), fallback = own(value, 'fallback');
    if (!fieldPath(field)) report('binding-path', `${at}.field`);
    if (mode !== undefined && (typeof mode !== 'string' || !spec.slots[key].modes.includes(mode)))
      report('binding-type', `${at}.mode`);
    if (fallback !== undefined && typeof fallback !== 'string') report('binding-fallback', `${at}.fallback`);
    for (const key of Object.keys(value))
      if (!['field', 'mode', 'fallback'].includes(key)) report('binding-key', `${at}.${key}`);
  }
}

const fieldPath = (value) => typeof value === 'string' &&
  value.split('.').every((part) => segment.test(part) && !unsafe.has(part));

function validate(input, surface, forest) {
  const issues = [];
  /** @type {Report} */
  const report = (code, path) => { issues.push(Object.freeze({ code, path })); };
  const target = surfaceId(surface), ids = new Set();
  const root = forest ? 'blocks' : 'block';
  let normalized = null;
  if (!target) report('block-surface', 'surface');
  else try {
    const data = copyData(input, root, report, new WeakMap());
    if (!issues.length) {
      if (!forest) normalized = visit(data, root);
      else if (Array.isArray(data) && data.length) normalized = walk(data, root);
      else report('block-tree', root);
    }
  } catch {
    report('block-data', root);
  }
  return Object.freeze({ ok: !issues.length, normalized: issues.length ? null : normalized,
    issues: Object.freeze(issues) });

  function walk(list, path) {
    return Object.freeze(list.map((node, index) => visit(node, `${path}[${index}]`)));
  }
  /** @param {unknown} node @param {string} path @returns {Readonly<Data> | undefined} */
  function visit(node, path) {
    if (!plain(node)) return report('block-node', path), undefined;
    const issue = (code, key) => report(code, `${path}.${key}`);
    const id = own(node, 'id'), spec = getBlockSchema(own(node, 'type'));
    if (typeof id !== 'string' || !id.trim()) issue('block-id', 'id');
    else if (ids.has(id)) return issue('block-id-duplicate', 'id'), undefined;
    else ids.add(id);
    if (!spec) return issue('block-type', 'type'), undefined;
    if (spec.surfaces[target].status === 'unsupported') issue('block-unsupported', 'type');
    for (const key of Object.keys(node)) {
      if (!common.includes(key) && !(spec.attributes.includes(key) && !key.includes('.')) &&
        !(key === 'slots' && spec.attributes.some((attr) => attr.startsWith('slots.'))))
        issue('block-attribute', key);
    }
    const slots = own(node, 'slots');
    if (slots !== undefined && !plain(slots)) issue('block-attribute', 'slots');
    if (plain(slots)) for (const key of Object.keys(slots))
      if (!spec.attributes.includes(`slots.${key}`)) issue('block-attribute', `slots.${key}`);
    bindings(node, spec, issue);
    const { roles, landmarks, heading } = spec;
    const role = own(node, 'role'), landmark = own(node, 'landmark'), level = own(node, 'level');
    if (role !== undefined && !roles.includes(role)) issue('block-role', 'role');
    if (landmark !== undefined && !landmarks.includes(landmark)) issue('block-landmark', 'landmark');
    if (level !== undefined && (!heading || typeof level !== 'number' ||
      !Number.isInteger(level) || level < 1 || level > heading.max))
      issue('heading-level', 'level');
    const children = own(node, 'blocks');
    if (spec.children ? !Array.isArray(children) : children !== undefined)
      issue('block-children', 'blocks');
    return Object.freeze({ ...(roles.length && { role: roles[0] }), ...(heading && { level: heading.level }),
      ...(landmarks.length === 1 && { landmark: landmarks[0] }), ...node,
      ...(spec.children && Array.isArray(children) && { blocks: walk(children, `${path}.blocks`) }) });
  }
}

/** Validate one block and its descendants. */
export const validateBlockNode = (node, surface = 'web') => validate(node, surface, false);

/** Validate a nonempty forest in reading order. */
export const validateBlockTree = (blocks, surface = 'web') => validate(blocks, surface, true);
