// The binding slot of each block type field-suggest.js knows, from tables of our own with no prototype, and the first
// mode a field binds in by the model's own check. Blocks and fields here are copies already read as own data.
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { accepts, fits } from './field-suggest-model.js';
import { isList, owns, push } from './field-suggest-read.js';
import { lookup, newMap, store } from './field-suggest-text.js';

/** @import { FieldBinding, FieldSchema as Field } from '../model/binding.js' */
/** @typedef {NonNullable<FieldBinding['mode']>} Mode */
/** @typedef {Field['type']} FieldType */
/** @typedef {Record<string, unknown>} Rec */
/** @typedef {{ __proto__?: null, title: string, types: FieldType[], hints: string[], legacyModes?: Mode[] }} Profile */
/** @typedef {{ title: string, hints: string[], types: FieldType[], id: unknown, type: string,
 *   modes: readonly unknown[] }} Slot */

// Our own tables, with no prototype: a key the caller names never reaches Object.prototype.
/** @type {Profile} */
const prose = { __proto__: null, title: 'Body', types: ['text', 'portableDoc', 'string'],
  hints: ['body', 'copy', 'description'] };
/** @type {Profile} */
const link = { __proto__: null, title: 'Link', types: ['url'], hints: ['link', 'url', 'destination', 'href'],
  legacyModes: ['link'] };
/** @type {Profile} */
const media = { __proto__: null, title: 'Image', types: ['image'], hints: ['image', 'photo', 'cover', 'media'] };

/** @type {Map<string, Profile>} */
const profiles = newMap();
const PROFILES = /** @type {[string, Profile][]} */ ([
  ['heading', { __proto__: null, title: 'Title', types: ['string', 'text'], hints: ['title', 'heading', 'headline'] }],
  ['paragraph', prose],
  ['text', { __proto__: null, ...prose, legacyModes: ['text', 'rich'] }],
  ['rich-text', { __proto__: null, ...prose, legacyModes: ['rich'] }],
  ['quote', { __proto__: null, ...prose, title: 'Quote', hints: ['quote', ...prose.hints] }],
  ['callout', { __proto__: null, ...prose, title: 'Callout', hints: ['callout', ...prose.hints] }],
  ['action', link], ['link', link], ['button', link],
  ['figure', media], ['image', media],
  ['toggle', { __proto__: null, title: 'Enabled', types: ['boolean'], hints: ['enabled', 'active'],
    legacyModes: ['value'] }],
  ['counter', { __proto__: null, title: 'Count', types: ['number'], hints: ['count', 'total'],
    legacyModes: ['value'] }],
]);
for (let i = 0; i < PROFILES.length; i++) store(profiles, PROFILES[i][0], PROFILES[i][1]);

/** The field a promotion proposes, before its name. @type {Field} */
export const SHARED = /** @type {Field} */ ({ __proto__: null, name: 'shared_copy', title: 'Shared copy',
  type: 'text' });

/** @param {readonly unknown[]} items @param {unknown} value */
export function indexIn(items, value) {
  for (let i = 0; i < items.length; i++) if (items[i] === value) return i;
  return -1;
}

/** The slot of a block copied as own data, or none. @param {Rec} block @returns {Slot | undefined} */
export function slotOf(block) {
  const type = block.type, profile = typeof type === 'string' ? lookup(profiles, type) : undefined;
  if (!profile || typeof type !== 'string') return;
  const contract = owns(BLOCK_CONTRACTS, type) ? BLOCK_CONTRACTS[type] : undefined;
  const modes = contract ? contract.bindingModes : profile.legacyModes ?? [];
  const rich = indexIn(profile.types, 'portableDoc') >= 0 && accepts('portableDoc', block.content);
  /** @type {FieldType[]} */ const types = [];
  /** @type {string[]} */ const hints = [];
  if (rich) push(types, 'portableDoc');
  for (let i = 0; i < profile.types.length; i++) {
    if (!rich || profile.types[i] !== 'portableDoc') push(types, profile.types[i]);
  }
  for (let i = 0; i < profile.hints.length; i++) push(hints, profile.hints[i]);
  return { title: profile.title, hints, types, id: block.id, type, modes: isList(modes) ? modes : [] };
}

/** The first of the slot's modes a field binds in, by the model's rules. @param {Slot} slot
 * @param {{ name?: unknown, type?: unknown }} field @returns {Mode | undefined} */
export function modeOf(slot, field) {
  for (let i = 0; i < slot.modes.length; i++) {
    if (fits(field.name, field.type, slot.type, slot.modes[i])) return /** @type {Mode} */ (slot.modes[i]);
  }
}
