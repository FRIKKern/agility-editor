/** @typedef {import('./binding.js').FieldSchema['type']} FieldType */
/** @typedef {import('./surface-id.js').Tier1SurfaceId} SurfaceId */
/** @typedef {keyof typeof SLOT_TYPES} SlotName */
/** @typedef {Readonly<{ name: SlotName, fieldTypes: readonly FieldType[] }>} SlotRule */
/** @typedef {Readonly<{
 *   media?: 'native' | 'static-image' | 'alt-text', cta?: 'native' | 'link' | 'text-link',
 *   table?: 'native' | 'stacked-table' | 'text-table'
 * }>} Projection */
/** @typedef {Readonly<{
 *   blockType: string, slots: readonly SlotRule[], surfaces: Readonly<Record<SurfaceId, Projection>>
 * }>} SpineElementSpec */

/** @type {readonly FieldType[]} */
const FIELD_TYPES = Object.freeze(['string', 'text', 'portableDoc', 'image', 'url', 'boolean', 'number']);
/** @type {readonly FieldType[]} */
const TEXT_TYPES = Object.freeze(['string', 'text']);
const SLOT_TYPES = Object.freeze({
  title: TEXT_TYPES,
  body: Object.freeze(FIELD_TYPES.filter((type) => type !== 'image' && type !== 'url')),
  media: Object.freeze(/** @type {FieldType[]} */ (['image'])),
  caption: TEXT_TYPES,
  action: Object.freeze(/** @type {FieldType[]} */ (['url'])),
  badge: Object.freeze(/** @type {FieldType[]} */ (['string', 'text', 'boolean', 'number'])),
});
const SLOT_NAMES = Object.freeze(/** @type {SlotName[]} */ (Object.keys(SLOT_TYPES)));
const STRUCTURAL_SLOTS = Object.freeze(['items', 'blocks', 'children', 'rows', 'cols', 'cells', 'headers', 'layout']);
const BLOCK_TYPE = Object.freeze(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);

const SURFACE_CAPABILITIES = Object.freeze({
  web: Object.freeze(['liveEditable', 'fieldBinding', 'nativeMedia', 'nativeCta', 'nativeTable']),
  email: Object.freeze([
    'readOnlyProjection', 'fieldBinding', 'staticImage', 'mediaAltText', 'linkedCta', 'stackedTable',
  ]),
  tui: Object.freeze(['readOnlyProjection', 'fieldBinding', 'mediaAltText', 'textCta', 'textTable']),
});
const LOWERING_CAPABILITIES = Object.freeze({
  media: Object.freeze({ native: 'nativeMedia', 'static-image': 'staticImage', 'alt-text': 'mediaAltText' }),
  cta: Object.freeze({ native: 'nativeCta', link: 'linkedCta', 'text-link': 'textCta' }),
  table: Object.freeze({ native: 'nativeTable', 'stacked-table': 'stackedTable', 'text-table': 'textTable' }),
});
const PROJECTION_KEYS = Object.freeze(Object.keys(LOWERING_CAPABILITIES));
const ENTRY_KEYS = Object.freeze(['blockType', 'slots', 'surfaces']);
const SLOT_KEYS = Object.freeze(['name', 'fieldTypes']);
const SURFACE_KEYS = Object.freeze(['web', 'email', 'mail', 'tui']);

/** @param {unknown} surfaceId @returns {SurfaceId | undefined} */
function canonicalSurfaceId(surfaceId) {
  if (surfaceId === 'mail') return 'email';
  if (surfaceId === 'web' || surfaceId === 'email' || surfaceId === 'tui') return surfaceId;
}

/** Look up an exact Tier-1 capability flag. @param {unknown} surfaceId @param {unknown} capability */
export function supportsSurfaceCapability(surfaceId, capability) {
  const id = canonicalSurfaceId(surfaceId);
  return id !== undefined && typeof capability === 'string' && SURFACE_CAPABILITIES[id].includes(capability);
}

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

/** @param {unknown} value @param {string} path @param {readonly string[]} keys @returns {object} */
function record(value, path, keys) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'Expected a plain record');
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) invalid(path, 'Expected a plain record');
  if (Reflect.ownKeys(value).some((key) => typeof key !== 'string' || !keys.includes(key))) {
    invalid(path, 'Unexpected property');
  }
  return value;
}

/** @param {object} value @param {string} key @param {string} path @returns {unknown} */
function ownData(value, key, path) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) {
    invalid(path, 'Expected an own enumerable data property');
  }
  return entry.value;
}

/** @param {unknown} value @param {string} path @param {number} limit @returns {unknown[]} */
function list(value, path, limit) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) invalid(path, 'Expected an array');
  const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  // Unique choices bound the length before any key enumeration or allocation.
  if (!Number.isSafeInteger(length) || length < 0 || length > limit || Reflect.ownKeys(value).length !== length + 1) {
    invalid(path, 'Expected a dense array of unique choices');
  }
  return Array.from({ length }, (_, index) => ownData(value, String(index), `${path}[${index}]`));
}

/** @param {unknown} value @returns {readonly SlotRule[]} */
function slotRules(value) {
  const slots = list(value, 'slots', SLOT_NAMES.length);
  /** @type {Map<SlotName, SlotRule>} */ const rules = new Map();
  for (const [index, input] of slots.entries()) {
    const path = `slots[${index}]`;
    const rule = record(input, path, SLOT_KEYS);
    const name = ownData(rule, 'name', `${path}.name`);
    if (typeof name === 'string' && STRUCTURAL_SLOTS.includes(name)) invalid(`${path}.name`, 'Structural slot');
    if (typeof name !== 'string' || !Object.hasOwn(SLOT_TYPES, name)) invalid(`${path}.name`, 'Unknown slot');
    const slot = /** @type {SlotName} */ (name);
    if (rules.has(slot)) invalid(`${path}.name`, 'Duplicate slot');
    const allowed = SLOT_TYPES[slot];
    const types = list(ownData(rule, 'fieldTypes', `${path}.fieldTypes`), `${path}.fieldTypes`, allowed.length);
    const fieldTypes = allowed.filter((type) => types.includes(type));
    if (!fieldTypes.length || fieldTypes.length !== types.length) {
      invalid(`${path}.fieldTypes`, 'Expected unique field types supported by the slot');
    }
    rules.set(slot, Object.freeze({ name: slot, fieldTypes: Object.freeze(fieldTypes) }));
  }
  return Object.freeze(SLOT_NAMES.filter((name) => rules.has(name)).map((name) => rules.get(name)));
}

/** @param {object} surfaces @param {SurfaceId} id @param {string} key @returns {Projection} */
function surfaceProjection(surfaces, id, key) {
  const path = `surfaces.${key}`;
  const input = record(ownData(surfaces, key, path), path, PROJECTION_KEYS);
  const entries = PROJECTION_KEYS.filter((kind) => Object.hasOwn(input, kind)).map((kind) => {
    const lowering = ownData(input, kind, `${path}.${kind}`);
    const capabilities = LOWERING_CAPABILITIES[kind];
    if (typeof lowering !== 'string' || !Object.hasOwn(capabilities, lowering) ||
      !supportsSurfaceCapability(id, capabilities[lowering])) {
      invalid(`${path}.${kind}`, 'Unsupported lowering for this surface');
    }
    return [kind, lowering];
  });
  return Object.freeze(Object.fromEntries(entries));
}

/**
 * Return a detached, normalized registration. Invalid registrations throw a TypeError with the failing path.
 * Each surface needs a projection record. An empty one uses the surface's regular content projection.
 * @param {unknown} entry @returns {SpineElementSpec}
 */
export function validateSpineElementRegistration(entry) {
  const input = record(entry, 'registration', ENTRY_KEYS);
  const blockType = ownData(input, 'blockType', 'blockType');
  if (typeof blockType !== 'string' || !BLOCK_TYPE.test(blockType) ||
    blockType === 'constructor' || blockType === 'prototype') invalid('blockType', 'Expected a safe block type');
  const slots = slotRules(ownData(input, 'slots', 'slots'));
  const surfaces = record(ownData(input, 'surfaces', 'surfaces'), 'surfaces', SURFACE_KEYS);
  const mail = Object.hasOwn(surfaces, 'mail');
  if (mail && Object.hasOwn(surfaces, 'email')) invalid('surfaces.email', 'Conflicting email and mail keys');
  return Object.freeze({ blockType, slots, surfaces: Object.freeze({
    web: surfaceProjection(surfaces, 'web', 'web'),
    email: surfaceProjection(surfaces, 'email', mail ? 'mail' : 'email'),
    tui: surfaceProjection(surfaces, 'tui', 'tui'),
  }) });
}

/** @param {string} blockType @param {readonly SlotRule[]} slots @param {Projection} web
 * @param {Projection} email @param {Projection} tui */
function spec(blockType, slots = [], web = {}, email = {}, tui = {}) {
  return validateSpineElementRegistration({ blockType, slots, surfaces: { web, email, tui } });
}

/** @param {SlotName} name @param {readonly FieldType[]} fieldTypes @returns {SlotRule} */
function slot(name, fieldTypes = SLOT_TYPES[name]) {
  return Object.freeze({ name, fieldTypes: Object.freeze(fieldTypes) });
}

const TITLE = slot('title');
const PROSE = slot('body', ['string', 'text', 'portableDoc']);
const MEDIA = slot('media');
const CAPTION = slot('caption');
const ACTION = slot('action');
const CARD_SLOTS = Object.freeze([TITLE, PROSE, MEDIA, ACTION]);

/** @param {string} blockType @param {readonly SlotRule[]} slots @param {Projection['media']} emailMedia */
function mediaSpec(blockType, slots, emailMedia = 'static-image') {
  return spec(blockType, slots, { media: 'native' }, { media: emailMedia }, { media: 'alt-text' });
}

/** @param {string} blockType @param {readonly SlotRule[]} slots @param {boolean} withMedia */
function actionSpec(blockType, slots, withMedia = false) {
  return spec(blockType, slots, { cta: 'native', ...(withMedia && { media: 'native' }) },
    { cta: 'link', ...(withMedia && { media: 'static-image' }) },
    { cta: 'text-link', ...(withMedia && { media: 'alt-text' }) });
}

const ELEMENTS = Object.freeze({
  heading: spec('heading', [TITLE]),
  paragraph: spec('paragraph', [PROSE]),
  text: spec('text', [PROSE]),
  body: spec('body', [slot('body')]),
  summary: spec('summary', [PROSE]),
  'rich-text': spec('rich-text', [slot('body', ['portableDoc'])]),
  quote: spec('quote', [PROSE]),
  callout: spec('callout', [TITLE, PROSE]),
  badge: spec('badge', [slot('badge')]),
  image: mediaSpec('image', [MEDIA]),
  figure: mediaSpec('figure', [MEDIA, CAPTION]),
  media: mediaSpec('media', [MEDIA, CAPTION]),
  video: mediaSpec('video', [MEDIA, CAPTION]),
  audio: mediaSpec('audio', [MEDIA, CAPTION], 'alt-text'),
  embed: mediaSpec('embed', [MEDIA, CAPTION], 'alt-text'),
  action: actionSpec('action', [ACTION]),
  button: actionSpec('button', [ACTION]),
  link: actionSpec('link', [ACTION]),
  cta: actionSpec('cta', [ACTION]),
  hero: actionSpec('hero', CARD_SLOTS, true),
  card: actionSpec('card', CARD_SLOTS, true),
  cards: actionSpec('cards', CARD_SLOTS, true),
  'field-bound': actionSpec('field-bound', [slot('body'), MEDIA, ACTION], true),
  table: spec('table', [CAPTION], { table: 'native' }, { table: 'stacked-table' }, { table: 'text-table' }),
  list: spec('list'),
  divider: spec('divider'),
  section: spec('section'),
  nav: spec('nav'),
  footer: spec('footer'),
  group: spec('group'),
});

/** Return the shared canonical spec for an exact block type.
 * @param {unknown} blockType @returns {SpineElementSpec | undefined}
 */
export function getSpineElementSpec(blockType) {
  if (typeof blockType === 'string' && Object.hasOwn(ELEMENTS, blockType)) return ELEMENTS[blockType];
}
