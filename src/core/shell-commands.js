import { bindingFinding, isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS, paletteContract as contract, previewTurnInto, TurnIntoPlanError }
  from '../model/contracts.js';
import { planFieldCreation } from '../ops/field-create.js';
import { OpRefused } from '../ops/place.js';
import { getShellProfile } from './shell-profile.js';

/** @typedef {import('./shell-profile.js').ShellProfile | string} Profile */
/** @typedef {import('./shell-profile.js').PreviewTarget} Surface */
/** @typedef {import('../ops/binding.js').BindingState} BindingState */
/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').FieldBinding['mode']} Mode */
/** @typedef {import('../ops/field-create.js').FieldOptions} FieldOptions */
/** @typedef {Partial<BindingState> & { section?: { id: string, readOnly?: boolean },
 *   selection?: { section: string, ids: readonly string[] } | null, readOnly?: boolean,
 *   tasteStage?: 1 | 2, shortcuts?: Readonly<Record<string, string | null>> }} Context */
/** @typedef {{ id: string, label: string, enabled: boolean, disabledReason: string | null,
 *   shortcut: string | null, choices?: string[] }} Command */
/** @typedef {{ field?: string, fallback?: string, newField?: FieldOptions, type?: string,
 *   map?: Record<string, string> }} Input */
/** @typedef {{ section: string, id: string, ifRev?: string }} Target */
/** @typedef {{ kind: 'create-field', target: Target, options: FieldOptions,
 *   preview: Pick<ReturnType<typeof planFieldCreation>, 'field' | 'binding' | 'initialValue'> }
 *   | { kind: 'binding-op', op: Target & (import('../ops/binding.js').BindField |
 *       import('../ops/binding.js').UnbindField) }
 *   | { kind: 'preview-turn-into', op: import('../ops/turn-into.js').TurnIntoOp, requiresConfirmation: boolean,
 *       ledger: import('../model/loss-ledger.js').BlockLedger }
 *   | { kind: 'inspect-taste', referenceSurface: 'web', surface: Surface, fromStage: 1 | 2, toStage: 1 | 2 }
 *   | { kind: 'switch-surface', from: Surface, to: Surface }} Intent */
/** @typedef {{ ok: true, intent: Intent } | { ok: false, reason: string, message?: string }} Result */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const LABELS = { web: 'Web', email: 'Email', tui: 'TUI' };
const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'];
const ALIASES = new Map([['control', 'ctrl'], ['option', 'alt'], ['cmd', 'meta'], ['command', 'meta']]);
const MODES = /** @type {Mode[]} */ (['text', 'rich', 'media', 'link', 'value']);
const ready = (/** @type {Intent} */ intent) => /** @type {const} */ ({ ok: true, intent });
const refused = (reason, message = undefined) =>
  /** @type {const} */ ({ ok: false, reason, ...(message !== undefined && { message }) });

function chord(/** @type {unknown} */ shortcut) {
  if (typeof shortcut !== 'string') return null;
  const parts = shortcut.toLowerCase().trim().split(/\s*\+\s*/).map((part) => ALIASES.get(part) ?? part);
  const key = parts.pop();
  if (!/^(?:[^\s\p{C}]|[a-z][a-z0-9]*)$/u.test(key) || MODIFIERS.includes(key)
    || parts.some((part) => !MODIFIERS.includes(part)) || new Set(parts).size !== parts.length) return null;
  return [...MODIFIERS.filter((part) => parts.includes(part)), key].join('+');
}

/** Conflicts between enabled commands, in palette order.
 * @param {readonly Pick<Command, 'id' | 'enabled' | 'shortcut'>[]} commands
 */
export function checkShortcutConflicts(commands) {
  /** @type {Map<string, string[]>} */ const groups = new Map();
  for (const { id, enabled, shortcut } of commands) {
    const key = chord(shortcut);
    if (!enabled || !key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  return Array.from(groups, ([shortcut, commandIds]) => ({ shortcut, commandIds }))
    .filter(({ commandIds }) => commandIds.length > 1);
}

/** @param {Profile} profile @param {Surface} surface @param {Context} context */
function resolve(profile, surface, context) {
  const shell = typeof profile === 'string' ? getShellProfile(profile) : profile;
  if (!SURFACES.includes(surface)) throw new RangeError('Unknown Tier-1 surface');
  const { section, selection } = context;
  const ids = selection?.ids ?? [];
  const sameSection = section?.id && selection?.section === section.id;
  const matches = sameSection && ids.length === 1 ? section.blocks.filter((block) => block.id === ids[0]) : [];
  const block = matches.length === 1 ? matches[0] : undefined;
  const surfaceReason = shell.previewTargets.includes(surface) ? null : 'surface-unavailable';
  const editReason = surfaceReason ?? (
    !ids.length ? 'no-selection'
      : ids.length > 1 ? 'multiple-selection'
      : !block ? 'stale-selection'
      : !shell.allowedBlockKinds.includes(block.type) ? 'block-kind-unavailable'
      : context.readOnly || section.readOnly === true || block.readOnly === true || block.locked === true
        ? 'read-only' : null);
  return { shell, surface, context, block, surfaceReason, editReason };
}

/** @typedef {ReturnType<typeof resolve>} Resolved */
/** @param {Block} block @param {BindingState['schema']} schema @param {string} field */
function modeFor(block, schema, field) {
  const modes = /** @type {readonly Mode[]} */ (contract(block.type)?.bindingModes ?? MODES);
  return modes.find((mode) => !bindingFinding({ ...block, binding: { field, mode } }, schema, 'binding'));
}

/** @param {Resolved} ctx @param {FieldOptions} [options] */
function createField(ctx, options) {
  try {
    const { context: { section, doc, schema }, block } = ctx;
    return { plan: planFieldCreation({ section, doc, schema }, block.id, options) };
  } catch (error) {
    if (!(error instanceof OpRefused)) throw error;
    return { reason: error.code, message: error.message };
  }
}

/** @param {Resolved} ctx */
function palette(ctx) {
  /** @type {Command[]} */ const commands = [];
  /** @type {{ commandId: string, reason: string }[]} */ const shortcutDiagnostics = [];
  const { shortcuts, schema, doc, tasteStage = 1 } = ctx.context;
  /** @param {string} id @param {string} label @param {string | null} disabledReason
 * @param {string} [defaultShortcut] @param {string[]} [choices]
   */
  function add(id, label, disabledReason, defaultShortcut = null, choices) {
    const configured = shortcuts && Object.hasOwn(shortcuts, id) ? shortcuts[id] : defaultShortcut;
    const shortcut = chord(configured);
    if (configured !== null && !shortcut) shortcutDiagnostics.push({ commandId: id, reason: 'invalid-shortcut' });
    commands.push({ id, label, enabled: disabledReason === null, disabledReason, shortcut,
      ...(choices && { choices }) });
  }

  const { block, surface, surfaceReason, editReason, shell } = ctx;
  const { capabilities, allowedBlockKinds, previewTargets } = shell;
  const binding = surfaceReason ?? (capabilities.fieldBinding ? editReason : 'field-binding-unavailable');
  const attach = binding ?? (block.type === 'section' ? 'binding-type' : null);
  const create = attach ?? (!capabilities.inlineNewField ? 'inline-field-unavailable'
    : block.binding != null ? 'already-bound' : createField(ctx).reason ?? null);
  const hasSchema = Array.isArray(schema?.fields);
  const fields = !attach && hasSchema ? [...new Set(schema.fields.map(({ name }) => name))]
    .filter((name) => name !== block.binding?.field && modeFor(block, schema, name)) : [];
  add('new-field', '+ New field', create, 'alt+shift+n');
  add('bind-field', 'Bind to Document Field', attach ?? (!hasSchema ? 'field-schema'
    : fields.length ? null : 'no-compatible-fields'), null, fields);
  add('unbind-field', 'Unbind Document Field', binding ?? (!block.binding ? 'not-bound'
    : isRecord(doc) ? null : 'field-state'));

  const types = !editReason && contract(block.type)
    ? Object.keys(BLOCK_CONTRACTS).filter((type) => type !== block.type && allowedBlockKinds.includes(type)) : [];
  add('turn-into', 'Turn into', editReason ?? (types.length ? null : 'no-conversion'), 'alt+shift+t', types);
  const taste = surfaceReason ?? (!capabilities.inspector ? 'inspector-unavailable' : surface === 'web'
    ? 'taste-surface' : tasteStage !== 1 && tasteStage !== 2 ? 'taste-stage' : null);
  add('inspect-taste', 'Inspect Stage 1 / Stage 2', taste, 'alt+shift+i');
  for (const target of SURFACES) {
    const reason = !previewTargets.includes(target) ? 'surface-unavailable' : target === surface
      ? 'already-on-surface' : null;
    add(`switch-surface:${target}`, `Switch to ${LABELS[target]}`, reason);
  }
  return { commands, shortcutDiagnostics, shortcutConflicts: checkShortcutConflicts(commands) };
}

/** Null overrides clear default shortcuts.
 * @param {Profile} profile @param {Surface} surface @param {Context} [context]
 */
export function resolveShellCommands(profile, surface, context = {}) {
  return palette(resolve(profile, surface, context));
}

/** @param {Resolved} ctx @param {Command} command @param {Input} input @returns {Result} */
function plan(ctx, command, input) {
  if (!command.enabled) return refused(command.disabledReason);
  const { block, surface, context: { section, schema, doc, tasteStage = 1 } } = ctx;
  const to = SURFACES.find((target) => command.id === `switch-surface:${target}`);
  if (to) return ready({ kind: 'switch-surface', from: surface, to });
  if (command.id === 'inspect-taste') return ready({ kind: 'inspect-taste', referenceSurface: 'web', surface,
    fromStage: tasteStage, toStage: tasteStage === 1 ? 2 : 1 });

  const rev = doc?._rev;
  const target = { section: section.id, id: block.id, ...(typeof rev === 'string' && { ifRev: rev }) };
  switch (command.id) {
    case 'new-field': {
      const { plan, reason, message } = createField(ctx, input.newField);
      if (reason) return refused(reason, message);
      const { field, binding, initialValue, type } = plan;
      return ready({ kind: 'create-field', target, options: { label: field.title, type },
        preview: { field, binding, initialValue } });
    }
    case 'bind-field': {
      const { field, fallback } = input;
      if (!command.choices.includes(field)) return refused('binding-field');
      if (fallback !== undefined && typeof fallback !== 'string') return refused('binding-fallback');
      const mode = modeFor(block, schema, field);
      return ready({ kind: 'binding-op', op: { op: 'bind-field', ...target, field, mode,
        ...(fallback !== undefined && { fallback }) } });
    }
    case 'unbind-field':
      return ready({ kind: 'binding-op', op: { op: 'unbind-field', ...target } });
    case 'turn-into': {
      const { type, map = {} } = input;
      if (!command.choices.includes(type)) return refused('turn-into-type');
      try {
        const { drops, ledger } = previewTurnInto(block, type, map);
        return ready({ kind: 'preview-turn-into', op: { op: 'turn-into', ...target, type, map: { ...map }, drops },
          requiresConfirmation: drops.length > 0, ledger });
      } catch (error) {
        if (error instanceof TurnIntoPlanError) return refused(error.code, error.message);
        if (error instanceof Error && error.name === 'DataCloneError') return refused('turn-into-data');
        throw error;
      }
    }
  }
}

/** Confirm lossy conversions. Replan field creation at the returned revision.
 * @param {Profile} profile @param {Surface} surface @param {Context} context
 * @param {{ id: string } | { shortcut: string }} trigger @param {Input} [input] @returns {Result}
 */
export function planShellCommand(profile, surface, context, trigger, input = {}) {
  const ctx = resolve(profile, surface, context);
  const { commands } = palette(ctx);
  if ('id' in trigger) {
    const command = commands.find((row) => row.id === trigger.id);
    return command ? plan(ctx, command, input) : refused('unknown-command');
  }
  const key = chord(trigger.shortcut);
  if (!key) return refused('invalid-shortcut');
  const rows = commands.filter((row) => row.shortcut === key);
  const active = rows.filter((row) => row.enabled);
  if (active.length > 1) return refused('shortcut-conflict');
  const command = active[0] ?? (rows.length === 1 ? rows[0] : undefined);
  return command ? plan(ctx, command, input) : refused('unassigned-shortcut');
}
