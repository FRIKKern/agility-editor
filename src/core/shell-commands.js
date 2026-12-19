// The shell's command palette and its intents. Each public call reads every argument it is given once, through
// one reader (see shell-commands-read.js), and then reads only that copy: unreadable data is a TypeError from the
// resolvers and the `shell-data` refusal from planShellCommand, before any of it reaches a verb.

import { previewTurnInto, TurnIntoPlanError } from '../model/contracts.js';
import { chord, conflicts } from './shell-commands-keys.js';
import { createField, isA, modeFor, palette, resolve, SURFACES, unreadable } from './shell-commands-palette.js';
import { append, holds, own, owns, shellReader, sizeOf } from './shell-commands-read.js';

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
 *   preview: Pick<import('../ops/field-create.js').Plan, 'field' | 'binding' | 'initialValue'> }
 *   | { kind: 'binding-op', op: Target & (import('../ops/binding.js').BindField |
 *       import('../ops/binding.js').UnbindField) }
 *   | { kind: 'preview-turn-into', op: import('../ops/turn-into.js').TurnIntoOp, requiresConfirmation: boolean,
 *       ledger: import('../model/loss-ledger.js').BlockLedger }
 *   | { kind: 'inspect-taste', referenceSurface: 'web', surface: Surface, fromStage: 1 | 2, toStage: 1 | 2 }
 *   | { kind: 'switch-surface', from: Surface, to: Surface }} Intent */
/** @typedef {{ ok: true, intent: Intent } | { ok: false, reason: string, message?: string }} Result */

const GLOBAL = globalThis, apply = GLOBAL.Reflect.apply, ErrorCtor = GLOBAL.Error;
const domName = GLOBAL.Reflect.getOwnPropertyDescriptor(GLOBAL.DOMException.prototype, 'name').get;

/** @param {unknown} intent built here from copied data */
const ready = (intent) => /** @type {const} */ ({ ok: true, intent: /** @type {Intent} */ (intent) });
const refused = (reason, message = undefined) =>
  /** @type {const} */ ({ ok: false, reason, ...(message !== undefined && { message }) });

/** Whether `error` is a structured-clone refusal, by its own or its built-in name. @param {unknown} error */
function cloneRefusal(error) {
  if (!isA(error, ErrorCtor)) return false;
  if (own(error, 'name') === 'DataCloneError') return true;
  try { return apply(domName, error, []) === 'DataCloneError'; } catch { return false; }
}

/** Every argument read once by one reader; `undefined` when any is unreadable. @param {unknown[]} args */
function readAll(args) {
  const reader = shellReader(), out = [];
  for (let i = 0; i < args.length; i++) {
    const value = reader.read(args[i]);
    if (value === reader.unread) return undefined;
    append(out, value);
  }
  return out;
}

/** Conflicts between enabled commands, in palette order.
 * @param {readonly Pick<Command, 'id' | 'enabled' | 'shortcut'>[]} commands
 */
export function checkShortcutConflicts(commands) {
  const args = readAll([commands]);
  if (args === undefined || sizeOf(args[0]) < 0) unreadable('Expected a list of commands');
  // As on main, a row that cannot be destructured (null or undefined) throws.
  for (let i = 0; i < sizeOf(args[0]); i++) if (own(args[0], i) == null) unreadable('Expected a command row');
  return conflicts(args[0]);
}

/** Null overrides clear default shortcuts. Unreadable data throws a TypeError.
 * @param {Profile} profile @param {Surface} surface @param {Context} [context]
 */
export function resolveShellCommands(profile, surface, context = {}) {
  const args = readAll([profile, surface, context]);
  if (args === undefined) unreadable('Unreadable shell command data');
  return palette(resolve(args[0], args[1], args[2]));
}

/** @typedef {ReturnType<typeof resolve>} Resolved */
/** @param {Resolved} ctx @param {Command} command @param {unknown} input @returns {Result} */
function plan(ctx, command, input) {
  if (!command.enabled) return refused(command.disabledReason);
  const { block, surface, section, schema, doc, tasteStage } = ctx;
  const choices = own(command, 'choices');
  for (let i = 0; i < SURFACES.length; i++) {
    const to = SURFACES[i];
    if (command.id === `switch-surface:${to}`) return ready({ kind: 'switch-surface', from: surface, to });
  }
  if (command.id === 'inspect-taste') return ready({ kind: 'inspect-taste', referenceSurface: 'web', surface,
    fromStage: tasteStage, toStage: tasteStage === 1 ? 2 : 1 });

  const rev = own(doc, '_rev');
  const target = { section: own(section, 'id'), id: own(block, 'id'), ...(typeof rev === 'string' && { ifRev: rev }) };
  switch (command.id) {
    case 'new-field': {
      const { plan, reason, message } = createField(ctx, own(input, 'newField'));
      if (reason) return refused(reason, message);
      const field = own(plan, 'field'), binding = own(plan, 'binding'), initialValue = own(plan, 'initialValue');
      return ready({ kind: 'create-field', target, options: { label: own(field, 'title'), type: own(plan, 'type') },
        preview: { field, binding, initialValue } });
    }
    case 'bind-field': {
      const field = own(input, 'field'), fallback = own(input, 'fallback');
      if (!holds(choices, field)) return refused('binding-field');
      if (fallback !== undefined && typeof fallback !== 'string') return refused('binding-fallback');
      const mode = modeFor(block, schema, field);
      return ready({ kind: 'binding-op', op: { op: 'bind-field', ...target, field, mode,
        ...(fallback !== undefined && { fallback }) } });
    }
    case 'unbind-field':
      return ready({ kind: 'binding-op', op: { op: 'unbind-field', ...target } });
    case 'turn-into': {
      const type = own(input, 'type'), given = own(input, 'map'), map = given === undefined ? {} : given;
      if (!holds(choices, type)) return refused('turn-into-type');
      try {
        const preview = previewTurnInto(/** @type {Block} */ (block), /** @type {string} */ (type),
          /** @type {Record<string, string>} */ (map)), drops = own(preview, 'drops');
        const copy = { .../** @type {object} */ (map) };
        return ready({ kind: 'preview-turn-into', op: { op: 'turn-into', ...target, type, map: copy, drops },
          requiresConfirmation: sizeOf(drops) > 0, ledger: own(preview, 'ledger') });
      } catch (error) {
        if (isA(error, TurnIntoPlanError)) return refused(/** @type {string} */ (own(error, 'code')),
          /** @type {string} */ (own(error, 'message')));
        if (cloneRefusal(error)) return refused('turn-into-data');
        throw error;
      }
    }
  }
}

/** Confirm lossy conversions. Replan field creation at the returned revision. Unreadable data is `shell-data`.
 * @param {Profile} profile @param {Surface} surface @param {Context} context
 * @param {{ id: string } | { shortcut: string }} trigger @param {Input} [input] @returns {Result}
 */
export function planShellCommand(profile, surface, context, trigger, input = {}) {
  const args = readAll([profile, surface, context, trigger, input]);
  if (args === undefined) return refused('shell-data');
  const ctx = resolve(args[0], args[1], args[2]), copied = args[3];
  const { commands } = palette(ctx);
  // As on main, where `'id' in trigger` threw, a trigger that is not an object throws.
  if (copied === null || typeof copied !== 'object') unreadable('Expected a command trigger');
  if (owns(copied, 'id')) {
    const id = own(copied, 'id');
    for (let i = 0; i < commands.length; i++) if (commands[i].id === id) return plan(ctx, commands[i], args[4]);
    return refused('unknown-command');
  }
  const key = chord(own(copied, 'shortcut'));
  if (!key) return refused('invalid-shortcut');
  /** @type {Command[]} */ const rows = [], active = [];
  for (let i = 0; i < commands.length; i++) {
    if (commands[i].shortcut !== key) continue;
    append(rows, commands[i]);
    if (commands[i].enabled) append(active, commands[i]);
  }
  if (active.length > 1) return refused('shortcut-conflict');
  const command = active.length > 0 ? active[0] : rows.length === 1 ? rows[0] : undefined;
  return command ? plan(ctx, command, args[4]) : refused('unassigned-shortcut');
}
