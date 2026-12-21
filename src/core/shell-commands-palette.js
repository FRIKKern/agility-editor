// The palette shell-commands.js resolves: the selected block, every command's disabled reason and shortcut, and
// the field and turn-into choices. It reads only what the caller's reader already copied, through own data slots
// and built-ins taken at load, so a key planted on a prototype never reaches a reason or a choice.

import { fieldPath } from '../model/binding.js';
import { BLOCK_CONTRACTS, paletteContract as contract } from '../model/contracts.js';
import { planFieldCreation } from '../ops/field-create.js';
import { OpRefused } from '../ops/place.js';
import { chord, conflicts } from './shell-commands-keys.js';
import { append, holds, isRecordData, own, owns, shown, sizeOf } from './shell-commands-read.js';
import { SHELL_PROFILES } from './shell-profile.js';

/** @typedef {import('./shell-commands.js').Command} Command */
/** @typedef {import('./shell-commands.js').Mode} Mode */
/** @typedef {import('./shell-commands.js').Block} Block */
/** @typedef {import('./shell-commands.js').BindingState} BindingState */
/** @typedef {import('./shell-commands.js').FieldOptions} FieldOptions */

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, apply = REFLECT.apply, construct = REFLECT.construct;
const keysOf = GLOBAL.Object.keys, hasOwn = GLOBAL.Object.hasOwn;
const TypeErrorCtor = GLOBAL.TypeError, RangeErrorCtor = GLOBAL.RangeError;
const hasInstance = GLOBAL.Function.prototype[GLOBAL.Symbol.hasInstance];

export const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const LABELS = { __proto__: null, web: 'Web', email: 'Email', tui: 'TUI' };
const MODES = /** @type {Mode[]} */ (['text', 'rich', 'media', 'link', 'value']);
// binding.js's field and block modes, so the first mode a binding fits is found with built-ins taken at load.
/** @type {Record<string, string>} */
const FIELD_MODES = { __proto__: null, string: 'text', text: 'text', portableDoc: 'rich', image: 'media',
  url: 'link', boolean: 'value', number: 'value' };
/** @type {Record<string, string[]>} */
const BLOCK_MODES = { __proto__: null, heading: ['text'], text: ['text', 'rich'], paragraph: ['text', 'rich'],
  'rich-text': ['rich', 'text'], image: ['media'], figure: ['media'], link: ['link'], button: ['link'] };

/** `value instanceof Ctor`, through the built-in taken at load. @param {unknown} value @param {Function} Ctor */
export const isA = (value, Ctor) => apply(hasInstance, Ctor, [value]);

/** @param {string} message @returns {never} */
export const unreadable = (message) => { throw construct(TypeErrorCtor, [message]); };

/** @param {unknown} profile @param {unknown} surface @param {unknown} context */
export function resolve(profile, surface, context) {
  if (typeof profile === 'string' && !apply(hasOwn, undefined, [SHELL_PROFILES, profile]))
    throw construct(RangeErrorCtor, ['Unknown shell profile']);
  const shell = typeof profile === 'string' ? own(SHELL_PROFILES, profile) : profile;
  if (!holds(SURFACES, surface)) throw construct(RangeErrorCtor, ['Unknown Tier-1 surface']);
  // As on main, where the context was destructured, a null or undefined context throws.
  if (context == null) unreadable('Expected a shell context');
  if (!isRecordData(shell)) unreadable('Expected a shell profile');
  const section = own(context, 'section'), selection = own(context, 'selection'), sectionId = own(section, 'id');
  const ids = own(selection, 'ids'), count = sizeOf(ids) < 0 ? 0 : sizeOf(ids);
  const blocks = own(section, 'blocks'), size = sizeOf(blocks);
  let block, matches = 0;
  if (sectionId && own(selection, 'section') === sectionId && count === 1) {
    for (let i = 0; i < size; i++) {
      const item = own(blocks, i);
      if (own(item, 'id') === own(ids, 0)) { block = item; matches += 1; }
    }
  }
  if (matches !== 1) block = undefined;
  const type = own(block, 'type');
  const surfaceReason = holds(own(shell, 'previewTargets'), surface) ? null : 'surface-unavailable';
  const editReason = surfaceReason ?? (
    !count ? 'no-selection'
      : count > 1 ? 'multiple-selection'
      : !block ? 'stale-selection'
      : !holds(own(shell, 'allowedBlockKinds'), type) ? 'block-kind-unavailable'
      : own(context, 'readOnly') || own(section, 'readOnly') === true || own(block, 'readOnly') === true
        || own(block, 'locked') === true ? 'read-only' : null);
  const tasteStage = own(context, 'tasteStage');
  return { __proto__: null, shell, surface, block, type, section, surfaceReason, editReason,
    doc: own(context, 'doc'), schema: own(context, 'schema'), shortcuts: own(context, 'shortcuts'),
    tasteStage: tasteStage === undefined ? 1 : tasteStage };
}

/** @typedef {ReturnType<typeof resolve>} Resolved */
/** @param {unknown} block @param {unknown} schema @param {unknown} field @returns {unknown} */
export function modeFor(block, schema, field) {
  if (!fieldPath(field)) return undefined;
  const list = own(schema, 'fields'), size = sizeOf(list);
  let found = false, type;
  for (let i = 0; i < size && !found; i++) {
    const entry = shown(list, i);
    if (shown(entry, 'name') === field) { found = true; type = shown(entry, 'type'); }
  }
  const mode = found && typeof type === 'string' ? FIELD_MODES[type] : undefined;
  if (mode === undefined) return undefined;
  const kind = shown(block, 'type'), allowed = typeof kind === 'string' ? BLOCK_MODES[kind] : undefined;
  if (allowed !== undefined && !holds(allowed, mode)) return undefined;
  return holds(own(contract(own(block, 'type')), 'bindingModes') ?? MODES, mode) ? mode : undefined;
}

/** @param {Resolved} ctx @param {unknown} [options] */
export function createField(ctx, options) {
  const { section, doc, schema, block } = ctx;
  try {
    const state = /** @type {BindingState} */ (/** @type {unknown} */ ({ section, doc, schema }));
    return { __proto__: null, plan: planFieldCreation(state, /** @type {string} */ (own(block, 'id')),
      /** @type {FieldOptions} */ (options)), reason: undefined, message: undefined };
  } catch (error) {
    if (!isA(error, OpRefused)) throw error;
    return { __proto__: null, plan: undefined, reason: /** @type {string} */ (own(error, 'code')),
      message: /** @type {string} */ (own(error, 'message')) };
  }
}

/** @param {Resolved} ctx */
export function palette(ctx) {
  /** @type {Command[]} */ const commands = [];
  /** @type {{ commandId: string, reason: string }[]} */ const shortcutDiagnostics = [];
  const { shortcuts, schema, doc, tasteStage, block, type, surface, surfaceReason, editReason, shell } = ctx;
  /** @param {string} id @param {string} label @param {string | null} disabledReason
   * @param {string} [defaultShortcut] @param {string[]} [choices] */
  function add(id, label, disabledReason, defaultShortcut = null, choices = undefined) {
    const configured = owns(shortcuts, id) ? own(shortcuts, id) : defaultShortcut;
    const shortcut = chord(configured);
    if (configured !== null && !shortcut) append(shortcutDiagnostics, { commandId: id, reason: 'invalid-shortcut' });
    append(commands, { id, label, enabled: disabledReason === null, disabledReason, shortcut,
      ...(choices && { choices }) });
  }

  const capabilities = own(shell, 'capabilities'), allowed = own(shell, 'allowedBlockKinds');
  const previewTargets = own(shell, 'previewTargets'), bound = own(block, 'binding');
  const binding = surfaceReason ?? (own(capabilities, 'fieldBinding') ? editReason : 'field-binding-unavailable');
  const attach = binding ?? (type === 'section' ? 'binding-type' : null);
  const create = attach ?? (!own(capabilities, 'inlineNewField') ? 'inline-field-unavailable'
    : bound != null ? 'already-bound' : createField(ctx).reason ?? null);
  const list = own(schema, 'fields'), hasSchema = sizeOf(list) >= 0;
  /** @type {string[]} */ const fields = [];
  if (!attach && hasSchema) {
    /** @type {unknown[]} */ const names = [];
    for (let i = 0; i < sizeOf(list); i++) {
      const name = own(own(list, i), 'name');
      if (!holds(names, name)) append(names, name);
    }
    for (let i = 0; i < names.length; i++)
      if (names[i] !== own(bound, 'field') && modeFor(block, schema, names[i])) append(fields, names[i]);
  }
  add('new-field', '+ New field', create, 'alt+shift+n');
  add('bind-field', 'Bind to Document Field', attach ?? (!hasSchema ? 'field-schema'
    : fields.length ? null : 'no-compatible-fields'), null, fields);
  add('unbind-field', 'Unbind Document Field', binding ?? (!bound ? 'not-bound'
    : isRecordData(doc) ? null : 'field-state'));

  /** @type {string[]} */ const types = [];
  if (!editReason && contract(type)) {
    const all = apply(keysOf, undefined, [BLOCK_CONTRACTS]);
    for (let i = 0; i < all.length; i++) if (all[i] !== type && holds(allowed, all[i])) append(types, all[i]);
  }
  add('turn-into', 'Turn into', editReason ?? (types.length ? null : 'no-conversion'), 'alt+shift+t', types);
  const taste = surfaceReason ?? (!own(capabilities, 'inspector') ? 'inspector-unavailable' : surface === 'web'
    ? 'taste-surface' : tasteStage !== 1 && tasteStage !== 2 ? 'taste-stage' : null);
  add('inspect-taste', 'Inspect Stage 1 / Stage 2', taste, 'alt+shift+i');
  for (let i = 0; i < SURFACES.length; i++) {
    const target = SURFACES[i];
    const reason = !holds(previewTargets, target) ? 'surface-unavailable' : target === surface
      ? 'already-on-surface' : null;
    add(`switch-surface:${target}`, `Switch to ${LABELS[target]}`, reason);
  }
  return { commands, shortcutDiagnostics, shortcutConflicts: conflicts(commands) };
}
