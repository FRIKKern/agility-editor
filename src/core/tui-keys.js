// A Web section's terminal shortcuts. Section, options, inputs and state are read once per call as own data
// (tui-keys-read.js), with built-ins taken at load and indexed loops, so no getter, prototype or proxy steers a route.
import { SHELL_PROFILES } from './shell-profile.js';
import { moveTuiFocus, planTuiFlow } from './tui-flow.js';
import {
  copier, EMPTY, freeze, hasOwn, holds, horizontalTarget, isList, newRecord, normalizeChord, overlay, ownRecord, push,
  put, rangeError, record, targetOf,
} from './tui-keys-read.js';

const DEFAULT_KEYS = /** @type {const} */ ([
  ['Tab', 'Tab'], ['Shift+Tab', 'Shift+Tab'], ['Escape', 'Escape'],
  ['ArrowUp', 'ArrowUp'], ['ArrowDown', 'ArrowDown'], ['ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight'],
  ['Home', 'Home'], ['End', 'End'], ['Enter', 'activate'], ['+', 'new-field'],
  ['Ctrl+P', 'toggle-preview'], ['Ctrl+Z', 'undo'], ['Ctrl+Shift+Z', 'redo'], ['Ctrl+Y', 'redo'],
  ['Ctrl+G', 'jump-block'], ['Ctrl+Shift+G', 'jump-landmark'],
]);
/** @type {Record<string, boolean>} */ const COMMANDS = newRecord();
for (let i = 0; i < DEFAULT_KEYS.length; i++) put(COMMANDS, DEFAULT_KEYS[i][1], true);
/** @type {Record<string, boolean>} */ const EXITS = { __proto__: null, Tab: true, 'Shift+Tab': true, Escape: true };

/** @typedef {typeof DEFAULT_KEYS[number][1]} Command */
/** @typedef {{ chord: string, command: Command }} Binding */
/** @typedef {string | { chord: string, targetId?: string }} KeyInput */
/** @typedef {import('./tui-flow.js').WebSection} WebSection */
/** @typedef {import('./tui-flow.js').Options} FlowOptions */
/** @typedef {import('./tui-flow.js').FlowPlan} FlowPlan */
/** @typedef {import('./shell-profile.js').ShellProfile} ShellProfile */
/** @typedef {Readonly<import('../model/types.js').Finding>} Finding */
/** @typedef {{ command?: Command, findings: Finding[] }} Route */
/** @typedef {1 | 2} Stage */
/** @typedef {Readonly<NonNullable<ReturnType<typeof moveTuiFocus>> & { stage: Stage }>} State */
/** @typedef {{ type: 'focus' | 'exit-focus' | 'undo' | 'redo' } |
 *   { type: 'activate' | 'new-field', blockId: string, bindingPath: string | null } |
 *   { type: 'toggle-preview', stage: Stage } |
 *   { type: 'choose-block' | 'choose-landmark', blockIds: string[] }} Effect */
/** @typedef {{ state: State, effect: Effect | null, findings: Finding[] }} Step */

/** @type {State} */
const INITIAL = freeze({ blockId: null, bindingPath: null, scrollTop: 0, stage: 1 });

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
const finding = (code, path, message) => freeze({ code, path, message });

/** @param {string} command @param {Record<string, unknown>} profile @param {boolean} readOnly */
function bindingRestriction(command, profile, readOnly) {
  const capabilities = record(profile.capabilities), previews = profile.previewTargets;
  if (command === 'new-field' && (!capabilities.fieldBinding || !capabilities.inlineNewField)) {
    return `${profile.id} does not support + New field.`;
  }
  if (command === 'toggle-preview' && !(isList(previews) && holds(previews, 'tui'))) {
    return `${profile.id} does not support terminal previews.`;
  }
  if (readOnly && (command === 'new-field' || command === 'undo' || command === 'redo')) {
    return `${command} requires a writable section.`;
  }
}

/** @param {unknown} aliases a copy @param {Record<string, unknown>} profile @param {boolean} readOnly */
function compileKeymap(aliases, profile, readOnly) {
  /** @type {string[]} */ const chords = [];
  /** @type {Record<string, string[]>} */ const groups = newRecord();
  /** @type {Finding[]} */ const findings = [];
  /** @type {[unknown, unknown, string][]} */ const bindings = [];
  for (let i = 0; i < DEFAULT_KEYS.length; i++) push(bindings, [DEFAULT_KEYS[i][0], DEFAULT_KEYS[i][1], '']);
  if (aliases !== undefined && !isList(aliases)) push(bindings, [null, null, 'bindings']);
  for (let i = 0; isList(aliases) && i < aliases.length; i++) {
    const { chord, command } = record(aliases[i]);
    push(bindings, [chord, command, `bindings[${i}]`]);
  }
  for (let i = 0; i < bindings.length; i++) {
    const raw = bindings[i][0], command = bindings[i][1], chord = normalizeChord(raw);
    if (chord === null || typeof command !== 'string' || COMMANDS[command] !== true) {
      push(findings, finding('invalid-binding', typeof raw === 'string' ? raw : bindings[i][2],
        'Use a valid chord and a known terminal command.'));
      continue;
    }
    if (groups[chord] === undefined) {
      put(groups, chord, []);
      push(chords, chord);
    }
    if (!holds(groups[chord], command)) push(groups[chord], command);
  }

  /** @type {Record<string, Route>} */ const routes = newRecord();
  for (let c = 0; c < chords.length; c++) {
    const chord = chords[c], commands = groups[chord];
    /** @type {Command[]} */ const enabled = [];
    /** @type {Finding[]} */ const issues = [];
    let exit, names = '';
    for (let i = 0; i < commands.length; i++) {
      const command = /** @type {Command} */ (commands[i]), reason = bindingRestriction(command, profile, readOnly);
      if (reason) push(issues, finding('binding-unavailable', chord, reason));
      else {
        names += `${enabled.length ? ', ' : ''}${command}`;
        push(enabled, command);
        // Only the original Tab, Shift+Tab, and Escape chords take priority in a collision.
        if (exit === undefined && EXITS[command] === true && normalizeChord(command) === chord) exit = command;
      }
    }
    const many = `Multiple commands for this chord: ${names}.`;
    if (enabled.length > 1) push(issues, finding('binding-conflict', chord, many));
    put(routes, chord, { command: enabled.length === 1 ? enabled[0] : exit, findings: issues });
    for (let i = 0; i < issues.length; i++) push(findings, issues[i]);
  }
  return { routes, findings: freeze(findings) };
}

const stateOf = /** @type {(state: object, changes?: object) => State} */ (/** @type {unknown} */ (overlay));

/** @param {FlowPlan} flow @param {string} blockId @param {Record<string, unknown>} state */
function focusAt(flow, blockId, state) {
  // Enter from the destination's predecessor to use the existing focus and scroll policy.
  const links = hasOwn(flow.focusLinks, blockId) ? flow.focusLinks[blockId] : undefined;
  return moveTuiFocus(flow, 'Tab', stateOf(state, { __proto__: null, blockId: links?.previous ?? null }));
}

/**
 * Project a section and compile its terminal shortcuts. Bindings add aliases to the defaults above.
 * The router owns only focus and preview stage. Every other effect is a request for the host to apply.
 * A targetId with a jump chord focuses that ID; without it, the effect lists the targets (headings are landmarks).
 * Left and Right use the nearest pane sharing a row. A disabled binding is a finding; the chord's others still work.
 * @param {WebSection} section
 * @param {FlowOptions & { profile?: ShellProfile['id'], bindings?: readonly Binding[] }} [options]
 */
export function createTuiKeyRouter(section, options) {
  const read = copier(), set = record(read(options));
  // A section that cannot be read as a record projects as an empty one, so the transform never meets no object.
  const whole = record(read(section)), copied = whole === EMPTY ? newRecord() : whole;
  const id = set.profile === undefined ? 'tui-workspace' : set.profile;
  if (typeof id !== 'string' || !hasOwn(SHELL_PROFILES, id)) throw rangeError('Unknown shell profile');
  // Our own profile, read with its own budget: a caller's large section cannot cut it short.
  const profile = record(copier()(SHELL_PROFILES[id]));
  // planTuiFlow reads only its own options from the copy.
  const flow = planTuiFlow(/** @type {WebSection} */ (copied), /** @type {FlowOptions} */ (set));
  /** @type {string[]} */ const landmarks = [];
  for (let i = 0; i < flow.headings.length; i++) push(landmarks, flow.headings[i].blockId);
  const { routes, findings } = compileKeymap(set.bindings, profile, flow.readOnly);
  const kinds = profile.allowedBlockKinds;

  /** @param {unknown} input a copy @param {unknown} given a copy @returns {Step} */
  function route(input, given) {
    /** @type {Record<string, unknown>} */ const key = typeof input === 'string' ? { __proto__: null, chord: input }
      : record(input);
    const state = record(given), raw = key.chord, targetId = key.targetId;
    const chord = normalizeChord(raw), found = chord !== null ? routes[chord] : undefined;
    /** @type {Finding[]} */ const issues = [];
    for (let i = 0; found && i < found.findings.length; i++) push(issues, found.findings[i]);
    const command = found?.command, target = targetOf(flow, state.blockId);
    const kept = stateOf(state);

    /** @param {Effect | null} effect @param {State} [next] @returns {Step} */
    const step = (effect, next = kept) => ({ effect, state: next, findings: issues });
    /** @param {string} message */
    const unavailable = (message) => {
      push(issues, finding('binding-unavailable', /** @type {string} */ (chord), message));
      return step(null);
    };
    /** @param {NonNullable<ReturnType<typeof moveTuiFocus>>} focus */
    const focusStep = (focus) => step({ type: focus.blockId === null ? 'exit-focus' : 'focus' },
      stateOf(state, /** @type {Record<string, unknown>} */ (focus)));

    switch (command) {
      case 'Tab': case 'Shift+Tab': case 'ArrowUp': case 'ArrowDown': case 'Home': case 'End': case 'Escape':
        return focusStep(moveTuiFocus(flow, command, kept));
      case 'ArrowLeft': case 'ArrowRight':
        return focusStep(target ? focusAt(flow, horizontalTarget(flow, target.blockId, command === 'ArrowRight'), state)
          : moveTuiFocus(flow, command === 'ArrowRight' ? 'Home' : 'End', kept));
      case 'activate':
        if (!target?.interactive) return unavailable('Focus an enabled action to activate it.');
        return step({ type: command, blockId: target.blockId, bindingPath: target.bindingPath });
      case 'new-field':
        if (!target?.editable || !isList(kinds) || !holds(kinds, target.type)) {
          return unavailable('Focus an editable block supported by this profile to add a field.');
        }
        return step({ type: command, blockId: target.blockId, bindingPath: target.bindingPath });
      case 'toggle-preview': {
        const stage = state.stage === 1 ? 2 : 1;
        return step({ type: command, stage }, stateOf(state, { __proto__: null, stage }));
      }
      case 'undo': case 'redo':
        return step({ type: command });
      case 'jump-block': case 'jump-landmark': {
        const ids = command === 'jump-block' ? flow.focusOrder : landmarks;
        if (targetId !== undefined) {
          return holds(ids, targetId) ? focusStep(focusAt(flow, /** @type {string} */ (targetId), state))
            : unavailable('The requested jump target is unavailable.');
        }
        if (!ids.length) return unavailable('There are no targets for this jump.');
        /** @type {string[]} */ const blockIds = [];
        for (let i = 0; i < ids.length; i++) push(blockIds, ids[i]);
        return step({ type: command === 'jump-block' ? 'choose-block' : 'choose-landmark', blockIds });
      }
      default:
        return step(null);
    }
  }

  /** @param {KeyInput} input @param {State} [state] @returns {Step} */
  function dispatch(input, state) {
    const copy = copier();
    return route(copy(input), copy(state === undefined ? INITIAL : state));
  }

  /** @param {readonly KeyInput[]} inputs @param {State} [state] */
  function simulate(inputs, state) {
    const copy = copier(), list = copy(inputs);
    let current = copy(state === undefined ? INITIAL : state);
    /** @type {Step[]} */ const steps = [];
    for (let i = 0; isList(list) && i < list.length; i++) {
      const result = route(list[i], current);
      // The router's own state is plain data it built: carried over as it is, never copied against the budget.
      current = ownRecord(result.state);
      push(steps, result);
    }
    return { state: stateOf(record(current)), steps };
  }

  return { dispatch, simulate, findings };
}
