import { BLOCK_CONTRACTS } from './contracts.js';

/** @typedef {import('./block-roles.js').BlockRole} BlockRole */
/**
 * @param {string} type @param {BlockRole} role @param {string[]} targets
 * @param {string[]} [fields] @param {string[]} [bindingModes]
 */
function contract(type, role, targets, fields = [], bindingModes = []) {
  const existing = BLOCK_CONTRACTS[type];
  return Object.freeze({
    type, role,
    fields: Object.freeze(existing ? [...existing.fields, ...fields] : fields),
    bindingModes: Object.freeze(existing?.bindingModes ?? bindingModes),
    targets: Object.freeze(targets),
  });
}

/** Common conversion targets are suggestions. Slot fields use dotted paths. */
export const CORE_30_TYPES = Object.freeze({
  accordion: contract('accordion', 'body', ['faq', 'tabs'], ['title', 'items', 'multiple']),
  action: contract('action', 'action', ['badge', 'paragraph']),
  audio: contract('audio', 'media', ['video', 'embed'], ['src', 'alt', 'caption', 'transcript'], ['media']),
  badge: contract('badge', 'summary', ['stat', 'action'], ['label', 'value', 'tone'], ['text', 'value']),
  calendar: contract('calendar', 'body', ['timeline', 'list'], ['title', 'events', 'timeZone']),
  callout: contract('callout', 'callout', ['paragraph', 'quote', 'cards']),
  cards: contract('cards', 'body', ['gallery', 'pricing', 'callout']),
  code: contract('code', 'body', ['paragraph', 'embed'], ['text', 'language', 'caption']),
  divider: contract('divider', 'divider', ['spacer'], ['size', 'style']),
  embed: contract('embed', 'media', ['video', 'map'], ['src', 'title', 'alt', 'caption', 'width', 'height']),
  faq: contract('faq', 'body', ['accordion', 'tabs'], ['title', 'items']),
  figure: contract('figure', 'media', ['image', 'gallery'], ['label']),
  form: contract('form', 'body', ['newsletter'], ['kind', 'title', 'questions', 'submitLabel', 'successMessage']),
  gallery: contract('gallery', 'media', ['cards', 'figure'], ['items', 'caption', 'layout']),
  heading: contract('heading', 'heading', ['paragraph', 'hero', 'quote']),
  hero: contract('hero', 'hero', ['heading', 'callout', 'cards'], [
    'heading', 'level', 'slots.title', 'slots.body', 'slots.media', 'slots.action',
  ]),
  image: contract('image', 'media', ['figure', 'gallery']),
  list: contract('list', 'body', ['cards', 'table'], ['items', 'ordered', 'start']),
  map: contract('map', 'media', ['embed', 'figure'], ['src', 'alt', 'caption', 'location', 'zoom']),
  newsletter: contract('newsletter', 'body', ['form', 'callout'], [
    'title', 'text', 'submitLabel', 'successMessage',
  ]),
  paragraph: contract('paragraph', 'body', ['heading', 'quote', 'callout', 'code']),
  pricing: contract('pricing', 'body', ['cards', 'table'], ['title', 'items', 'currency', 'billingPeriod']),
  quote: contract('quote', 'quote', ['paragraph', 'testimonial', 'callout']),
  spacer: contract('spacer', 'divider', ['divider'], ['size']),
  stat: contract('stat', 'summary', ['badge', 'paragraph'], ['label', 'value', 'unit', 'description'], ['value']),
  table: contract('table', 'body', ['list', 'pricing'], ['columns', 'rows', 'caption', 'header']),
  tabs: contract('tabs', 'body', ['accordion', 'faq'], ['title', 'items', 'active']),
  testimonial: contract('testimonial', 'quote', ['quote', 'cards'], ['text', 'content', 'attribution', 'slots.media']),
  timeline: contract('timeline', 'body', ['calendar', 'list'], ['title', 'events']),
  video: contract('video', 'media', ['embed', 'audio', 'figure'], [
    'src', 'alt', 'caption', 'poster', 'tracks', 'width', 'height',
  ], ['media']),
});

/** @param {unknown} type */
export function getTypeContract(type) {
  return typeof type === 'string' && Object.hasOwn(CORE_30_TYPES, type) ? CORE_30_TYPES[type] : null;
}

/**
 * Compare declared field paths. Explicit mappings take both paths out of same-name matching.
 * The kept list names same-path copies made implicitly. The mapped record lists explicit source-to-target pairs.
 * The ledger covers the contract's fields. A stored block's optional values, legacy keys and bindings
 * are checked by the operation planner.
 * @param {string} from @param {string} to @param {unknown} [fieldMap]
 */
export function computeLossLedger(from, to, fieldMap = {}) {
  const source = getTypeContract(from);
  const target = getTypeContract(to);
  if (!source || !target) throw new RangeError('Both block types need a catalog contract');
  const prototype = fieldMap && Object.getPrototypeOf(fieldMap);
  if (fieldMap === null || typeof fieldMap !== 'object'
    || (prototype !== Object.prototype && prototype !== null)) {
    throw new RangeError('Field map must be an object of source and destination paths');
  }

  /** @type {Map<string, string>} */ const explicit = new Map();
  /** @type {Set<string>} */ const written = new Set();
  for (const key of Reflect.ownKeys(fieldMap)) {
    const entry = Object.getOwnPropertyDescriptor(fieldMap, key);
    const destination = entry?.value;
    if (typeof key !== 'string' || !entry?.enumerable || !source.fields.includes(key)
      || !target.fields.includes(destination) || written.has(destination)) {
      throw new RangeError('Field map needs a declared source path and a unique declared destination path');
    }
    explicit.set(key, destination);
    written.add(destination);
  }

  /** @type {Record<string, string>} */ const mapped = {};
  const kept = [];
  const drops = [];
  for (const path of source.fields.toSorted()) {
    if (explicit.has(path)) {
      mapped[path] = explicit.get(path);
    } else if (target.fields.includes(path) && !written.has(path)) {
      kept.push(path);
    } else {
      drops.push(path);
    }
  }
  return Object.freeze({
    from, to, kept: Object.freeze(kept), mapped: Object.freeze(mapped), drops: Object.freeze(drops), signed: true,
  });
}

/**
 * Check a catalog-based turn-into op before it is applied.
 * @param {{ op: 'turn-into', id: string, from: string, type: string, map?: unknown, drops?: unknown }} op
 */
export function verifyTurnIntoDrops(op) {
  if (op?.op !== 'turn-into' || typeof op.id !== 'string' || !op.id) {
    throw new TypeError('Expected a turn-into op with a block id');
  }
  const { drops: expectedDrops } = computeLossLedger(op.from, op.type, op.map);
  const { drops } = op;
  if (!Object.hasOwn(op, 'drops') || !Array.isArray(drops) || drops.length !== expectedDrops.length
    || expectedDrops.some((path, index) => !Object.hasOwn(drops, index) || drops[index] !== path)) {
    return { ok: false, reason: 'turn-into needs the exact sorted loss ledger', expectedDrops };
  }
  return { ok: true };
}
