import { getShellProfile } from './shell-profile.js';
import { moveTuiFocus, planTuiFlow } from './tui-flow.js';

const DEFAULT_KEYS = /** @type {const} */ ([
  ['Tab', 'Tab'], ['Shift+Tab', 'Shift+Tab'], ['Escape', 'Escape'],
  ['ArrowUp', 'ArrowUp'], ['ArrowDown', 'ArrowDown'], ['ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight'],
  ['Home', 'Home'], ['End', 'End'], ['Enter', 'activate'], ['+', 'new-field'],
  ['Ctrl+P', 'toggle-preview'], ['Ctrl+Z', 'undo'], ['Ctrl+Shift+Z', 'redo'], ['Ctrl+Y', 'redo'],
  ['Ctrl+G', 'jump-block'], ['Ctrl+Shift+G', 'jump-landmark'],
]);
const COMMANDS = new Set(DEFAULT_KEYS.map(([, command]) => command));
const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'];
const EXITS = new Set(['Tab', 'Shift+Tab', 'Escape']);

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
const INITIAL = Object.freeze({ blockId: null, bindingPath: null, scrollTop: 0, stage: 1 });

/** @param {string} chord */
function normalizeChord(chord) {
  const modifiers = chord.trim().toLowerCase().split(/\+(?!$)/).map((part) => part.trim());
  let key = modifiers.pop();
  if (!/^(?:[a-z][a-z\d-]*|[!-~])$/.test(key) || new Set(modifiers).size !== modifiers.length
    || modifiers.some((part) => !MODIFIERS.includes(part))) return null;
  const ordered = MODIFIERS.filter((part) => modifiers.includes(part));
  if ((key === '=' || key === '+') && ordered.includes('shift')) {
    ordered.splice(ordered.indexOf('shift'), 1);
    key = '+';
  }
  return [...ordered, key].join('+');
}

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
const finding = (code, path, message) => Object.freeze({ code, path, message });

/** @param {Command} command @param {ShellProfile} profile @param {boolean} readOnly */
function bindingRestriction(command, { capabilities, previewTargets, id }, readOnly) {
  if (command === 'new-field' && (!capabilities.fieldBinding || !capabilities.inlineNewField)) {
    return `${id} does not support + New field.`;
  }
  if (command === 'toggle-preview' && !previewTargets.includes('tui')) {
    return `${id} does not support terminal previews.`;
  }
  if (readOnly && (command === 'new-field' || command === 'undo' || command === 'redo')) {
    return `${command} requires a writable section.`;
  }
}

/** @param {readonly Binding[]} aliases @param {ShellProfile} profile @param {boolean} readOnly */
function compileKeymap(aliases, profile, readOnly) {
  /** @type {Map<string, Set<Command>>} */ const groups = new Map();
  /** @type {Finding[]} */ const findings = [];
  const bindings = [...DEFAULT_KEYS, ...aliases.map(({ chord, command }) => /** @type {const} */ ([chord, command]))];
  for (const [raw, command] of bindings) {
    const chord = normalizeChord(raw);
    if (!chord || !COMMANDS.has(command)) {
      findings.push(finding('invalid-binding', raw, 'Use a valid chord and a known terminal command.'));
      continue;
    }
    if (!groups.has(chord)) groups.set(chord, new Set());
    groups.get(chord).add(command);
  }

  /** @type {Map<string, Route>} */ const routes = new Map();
  for (const [chord, commands] of groups) {
    /** @type {Command[]} */ const enabled = [];
    /** @type {Finding[]} */ const issues = [];
    for (const command of commands) {
      const reason = bindingRestriction(command, profile, readOnly);
      if (reason) issues.push(finding('binding-unavailable', chord, reason));
      else enabled.push(command);
    }
    // Only the original Tab, Shift+Tab, and Escape chords take priority in a collision.
    const exit = enabled.find((command) => EXITS.has(command) && normalizeChord(command) === chord);
    if (enabled.length > 1) {
      issues.push(finding('binding-conflict', chord, `Multiple commands for this chord: ${enabled.join(', ')}.`));
    }
    routes.set(chord, { command: enabled.length === 1 ? enabled[0] : exit, findings: issues });
    findings.push(...issues);
  }
  return { routes, findings: Object.freeze(findings) };
}

/** @param {FlowPlan} flow @param {string} blockId @param {boolean} right */
function horizontalTarget(flow, blockId, right) {
  const [top, left, bottom, end] = flow.targets[blockId].area;
  let target = blockId;
  let gap = Infinity;
  for (const id of flow.focusOrder) {
    if (id === blockId) continue;
    const [rowStart, colStart, rowEnd, colEnd] = flow.targets[id].area;
    if (rowStart >= bottom || rowEnd <= top) continue;
    const distance = right ? colStart - end : left - colEnd;
    if (distance >= 0 && distance < gap) {
      gap = distance;
      target = id;
    }
  }
  return target;
}

/** @param {FlowPlan} flow @param {string} blockId @param {State} state */
function focusAt(flow, blockId, state) {
  // Enter from the destination's predecessor to use the existing focus and scroll policy.
  return moveTuiFocus(flow, 'Tab', { ...state, blockId: flow.focusLinks[blockId].previous });
}

/**
 * Project a section and compile its terminal shortcuts. Bindings add aliases to the defaults above.
 * The router owns only focus and preview stage. Every other effect is a request for the host to apply.
 * Supply a targetId with a jump chord to focus that ID. Without it, the effect lists the available targets.
 * Headings in the flow outline are the landmark stops. Left and Right use the nearest pane sharing a row.
 * Disabled bindings produce findings and leave enabled commands on the same chord available.
 * @param {WebSection} section
 * @param {FlowOptions & { profile?: ShellProfile['id'], bindings?: readonly Binding[] }} [options]
 */
export function createTuiKeyRouter(section, { profile: id = 'tui-workspace', bindings = [], ...options } = {}) {
  const profile = getShellProfile(id);
  const flow = planTuiFlow(section, options);
  const landmarks = flow.headings.map(({ blockId }) => blockId);
  const { routes, findings } = compileKeymap(bindings, profile, flow.readOnly);

  /** @param {KeyInput} input @param {State} [state] @returns {Step} */
  function dispatch(input, state = INITIAL) {
    const { chord: raw, targetId } = typeof input === 'string' ? { chord: input } : input;
    const chord = normalizeChord(raw);
    const route = routes.get(chord);
    const issues = route?.findings.slice() ?? [];
    const command = route?.command;
    const target = state.blockId !== null && Object.hasOwn(flow.targets, state.blockId)
      ? flow.targets[state.blockId] : undefined;

    /** @param {Effect | null} effect @param {State} [next] @returns {Step} */
    const step = (effect, next = state) => ({ effect, state: next, findings: issues });
    /** @param {string} message */
    const unavailable = (message) => {
      issues.push(finding('binding-unavailable', chord, message));
      return step(null);
    };
    /** @param {NonNullable<ReturnType<typeof moveTuiFocus>>} focus */
    const focusStep = (focus) =>
      step({ type: focus.blockId === null ? 'exit-focus' : 'focus' }, { ...state, ...focus });

    switch (command) {
      case 'Tab': case 'Shift+Tab': case 'ArrowUp': case 'ArrowDown': case 'Home': case 'End': case 'Escape':
        return focusStep(moveTuiFocus(flow, command, state));
      case 'ArrowLeft': case 'ArrowRight':
        return focusStep(target ? focusAt(flow, horizontalTarget(flow, target.blockId, command === 'ArrowRight'), state)
          : moveTuiFocus(flow, command === 'ArrowRight' ? 'Home' : 'End', state));
      case 'activate':
        if (!target?.interactive) return unavailable('Focus an enabled action to activate it.');
        return step({ type: command, blockId: target.blockId, bindingPath: target.bindingPath });
      case 'new-field':
        if (!target?.editable || !profile.allowedBlockKinds.includes(target.type)) {
          return unavailable('Focus an editable block supported by this profile to add a field.');
        }
        return step({ type: command, blockId: target.blockId, bindingPath: target.bindingPath });
      case 'toggle-preview': {
        const stage = state.stage === 1 ? 2 : 1;
        return step({ type: command, stage }, { ...state, stage });
      }
      case 'undo': case 'redo':
        return step({ type: command });
      case 'jump-block': case 'jump-landmark': {
        const ids = command === 'jump-block' ? flow.focusOrder : landmarks;
        if (targetId !== undefined) {
          return ids.includes(targetId) ? focusStep(focusAt(flow, targetId, state))
            : unavailable('The requested jump target is unavailable.');
        }
        if (!ids.length) return unavailable('There are no targets for this jump.');
        return step({ type: command === 'jump-block' ? 'choose-block' : 'choose-landmark', blockIds: [...ids] });
      }
      default:
        return step(null);
    }
  }

  /** @param {readonly KeyInput[]} inputs @param {State} [state] */
  function simulate(inputs, state = INITIAL) {
    const steps = inputs.map((input) => {
      const result = dispatch(input, state);
      state = result.state;
      return result;
    });
    return { state, steps };
  }

  return { dispatch, simulate, findings };
}
