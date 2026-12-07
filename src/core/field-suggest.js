import { acceptsFieldValue, bindingFinding, fieldPath, resolveBlockValue } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';

/** @import { BindingBlock as Block, FieldBinding, FieldSchema as Field } from '../model/binding.js' */
/** @import { BindingState } from '../ops/binding.js' */
/** @typedef {NonNullable<FieldBinding['mode']>} Mode */
/** @typedef {Field['type']} FieldType */
/** @typedef {BindingState<{ blocks: Block[], readOnly?: boolean }> & { readOnly?: boolean }} State */
/** @typedef {{ kind: 'field', field: Field, mode: Mode }} Existing */
/** @typedef {{ kind: 'new', label: '+ New field', field: Field, mode: Mode }} NewField */
/** @typedef {{ blockIds: string[], field: Field, mode: 'text', initialValue: string }} Promotion */

/** @typedef {{ title: string, types: FieldType[], hints: string[], legacyModes?: Mode[] }} Profile */
/** @type {Profile} */
const prose = { title: 'Body', types: ['text', 'portableDoc', 'string'], hints: ['body', 'copy', 'description'] };
/** @type {Profile} */
const link = { title: 'Link', types: ['url'], hints: ['link', 'url', 'destination', 'href'], legacyModes: ['link'] };
/** @type {Profile} */
const media = { title: 'Image', types: ['image'], hints: ['image', 'photo', 'cover', 'media'] };

/** @type {Map<string, Profile>} */
const profiles = new Map([
  ['heading', { title: 'Title', types: ['string', 'text'], hints: ['title', 'heading', 'headline'] }],
  ['paragraph', prose],
  ['text', { ...prose, legacyModes: ['text', 'rich'] }],
  ['rich-text', { ...prose, legacyModes: ['rich'] }],
  ['quote', { ...prose, title: 'Quote', hints: ['quote', ...prose.hints] }],
  ['callout', { ...prose, title: 'Callout', hints: ['callout', ...prose.hints] }],
  ['action', link], ['link', link], ['button', link],
  ['figure', media], ['image', media],
  ['toggle', { title: 'Enabled', types: ['boolean'], hints: ['enabled', 'active'], legacyModes: ['value'] }],
  ['counter', { title: 'Count', types: ['number'], hints: ['count', 'total'], legacyModes: ['value'] }],
]);

/** The picker and the suggestions use the same slot rules. @param {Block} block */
export function bindingSlot(block) {
  const profile = profiles.get(block.type);
  if (!profile) return;
  const { title, hints, types } = profile;
  const { id, type } = block;
  const modes = Object.hasOwn(BLOCK_CONTRACTS, type)
    ? BLOCK_CONTRACTS[type].bindingModes : profile.legacyModes ?? [];
  const rich = types.includes('portableDoc') && acceptsFieldValue('portableDoc', block.content);
  /** @type {FieldType[]} */
  const orderedTypes = rich ? ['portableDoc', ...types.filter((t) => t !== 'portableDoc')] : [...types];
  return {
    title, hints: [...hints], types: orderedTypes,
    /** @param {Field} field */
    modeFor(field) {
      return /** @type {readonly Mode[]} */ (modes).find((mode) =>
        !bindingFinding({ id, type, binding: { field: field.name, mode } }, { type: '', fields: [field] }, 'binding'));
    },
  };
}

/** @param {string} value */
export function fieldSlug(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** @param {string} title @param {string} fallback @param {Set<string>} taken */
export function availableFieldName(title, fallback, taken) {
  let base = fieldSlug(title);
  if (/^[0-9]/.test(base)) base = `field_${base}`;
  if (!fieldPath(base)) base = fieldSlug(fallback);
  let name = base;
  for (let suffix = 2; taken.has(name); suffix++) name = `${base}_${suffix}`;
  return name;
}

/** @param {State} state */
function occupiedNames({ doc, schema, section }) {
  const names = new Set(Object.getOwnPropertyNames(doc));
  for (const field of schema.fields) {
    names.add(fieldPath(field.name)?.[0]);
    names.add(fieldPath(Object.getOwnPropertyDescriptor(field, 'key')?.value)?.[0]);
  }
  for (const block of section.blocks) names.add(fieldPath(block.binding?.field)?.[0]);
  return names;
}

/** @param {State} state */
function editableBlocks(state) {
  if (state.readOnly === true || state.section.readOnly === true) return [];
  const ids = new Set(), duplicates = new Set();
  for (const { id } of state.section.blocks) {
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  return state.section.blocks.filter((block) => typeof block.id === 'string' && block.id.trim()
    && !duplicates.has(block.id) && block.binding === undefined && block.readOnly !== true && block.locked !== true);
}

/** @param {Block} block */
function localCopy(block) {
  if (acceptsFieldValue('portableDoc', block.content)) return '';
  const value = resolveBlockValue({ ...block, binding: { field: 'copy', mode: 'text' } }, {});
  return typeof value === 'string' ? value : '';
}

/** @param {unknown} value @returns {string[]} */
function words(value) {
  if (typeof value !== 'string') return [];
  return value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** @param {string} a @param {string} b */
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Rank compatible fields by exact label, label tokens, local copy tokens, slot hints, type preference and path.
 * The final row proposes an available name and preferred type for a new field.
 * @param {State} state @param {string} blockId @returns {(Existing | NewField)[]}
 */
export function suggestFieldBindings(state, blockId) {
  const block = editableBlocks(state).find(({ id }) => id === blockId);
  const slot = block && bindingSlot(block);
  if (!slot) return [];

  const label = [block.label, block.title, block.name].find((value) => typeof value === 'string' && value.trim());
  const labelTokens = words(label);
  const labelWords = new Set(labelTokens), labelKey = labelTokens.join(' ');
  const copyWords = new Set(words(slot.types.includes('text') ? localCopy(block) : undefined));
  const seen = new Set();
  const ranked = state.schema.fields.flatMap((field) => {
    if (seen.has(field.name)) return [];
    seen.add(field.name);
    const order = slot.types.indexOf(field.type);
    const mode = order < 0 ? undefined : slot.modeFor(field);
    if (!mode) return [];
    const bound = { id: block.id, type: block.type, binding: { field: field.name, mode } };
    const value = resolveBlockValue(bound, state.doc);
    if (value !== undefined && !acceptsFieldValue(field.type, value)) return [];

    const path = words(field.name), leaf = words(field.name.split('.').at(-1)), title = words(field.title);
    const tokens = [...new Set([...path, ...title])];
    const exact = Boolean(labelKey) && [path, leaf, title].some((w) => w.join(' ') === labelKey);
    return [{ field, mode, order, exact: Number(exact),
      label: tokens.filter((w) => labelWords.has(w)).length, copy: tokens.filter((w) => copyWords.has(w)).length,
      hint: Number(slot.hints.some((w) => tokens.includes(w))) }];
  });
  ranked.sort((a, b) => b.exact - a.exact || b.label - a.label || b.copy - a.copy || b.hint - a.hint
    || a.order - b.order || compare(a.field.name, b.field.name));

  /** @type {(Existing | NewField)[]} */
  const result = ranked.map(({ field, mode }) => ({ kind: 'field', field: structuredClone(field), mode }));
  const title = typeof label === 'string' ? label.trim() : slot.title;
  const name = availableFieldName(title, slot.title, occupiedNames(state));
  for (const type of slot.types) {
    const field = { name, title, type };
    const mode = slot.modeFor(field);
    if (mode) {
      result.push({ kind: 'new', label: '+ New field', field, mode });
      break;
    }
  }
  return result;
}

const sharedCopy = /** @type {const} */ ({ name: 'shared_copy', title: 'Shared copy', type: 'text' });

/**
 * Propose one shared text field for each exact, nonblank repeat in the section's editable text slots.
 * Keep each original character in the seed. Order by reuse count, then copy, and sort the ids.
 * @param {State} state @returns {Promotion[]}
 */
export function suggestFieldPromotions(state) {
  /** @type {Map<string, string[]>} */
  const repeats = new Map();
  for (const block of editableBlocks(state)) {
    if (bindingSlot(block)?.modeFor(sharedCopy) !== 'text') continue;
    const value = localCopy(block);
    if (!value.trim()) continue;
    if (!repeats.has(value)) repeats.set(value, []);
    repeats.get(value).push(block.id);
  }
  const groups = [...repeats].filter(([, ids]) => ids.length > 1)
    .sort(([a, idsA], [b, idsB]) => idsB.length - idsA.length || compare(a, b));
  const taken = occupiedNames(state);
  return groups.map(([initialValue, ids]) => {
    const title = initialValue.trim();
    const name = availableFieldName(title, sharedCopy.title, taken);
    taken.add(name);
    return { blockIds: ids.sort(compare), field: { ...sharedCopy, name, title }, mode: 'text', initialValue };
  });
}
