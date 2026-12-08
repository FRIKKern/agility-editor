import { planShellCommand, resolveShellCommands } from '../core/shell-commands.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../core/shell-commands.js').Command} Command */
/** @typedef {import('../core/shell-commands.js').Intent} Intent */
/** @typedef {import('../core/shell-commands.js').Input} Input */
/** @typedef {Command & { intent?: Intent }} Selection */
/** @typedef {{ profile?: import('../core/shell-commands.js').Profile,
 *   surface?: import('../core/shell-commands.js').Surface, context?: import('../core/shell-commands.js').Context,
 *   platform?: string, inputs?: Readonly<Record<string, Input>> }} PaletteState */
/** @typedef {HTMLElement & { api?: { isOpen: () => boolean, setOpen: (open: boolean) => void } }} DialogPart */

const LABELS = new Map([
  ['new-field', 'New field'], ['bind-field', 'Bind to document field'],
  ['unbind-field', 'Unbind document field'], ['inspect-taste', 'Compare preview stages'],
]);

const REASONS = {
  'surface-unavailable': 'This preview is unavailable in the current editor.',
  'no-selection': 'Select a block first.',
  'multiple-selection': 'Select one block to use this command.',
  'stale-selection': 'Select an existing block to use this command.',
  'block-kind-unavailable': 'This block type is unavailable in the current editor.',
  'read-only': 'The selection is read-only.',
  'field-binding-unavailable': 'Field binding is unavailable in the current editor.',
  'inline-field-unavailable': 'Field creation is unavailable in the current editor.',
  'already-bound': 'The selected block already has a field binding.',
  'not-bound': 'The selected block has no field binding.',
  'field-schema': 'A document schema is needed to bind a field.',
  'field-state': 'Document fields and values are unavailable.',
  'no-compatible-fields': 'There are no compatible document fields.',
  'binding-type': 'This field type and block type do not work together.',
  'binding-value': 'The selected block has no compatible field value.',
  'binding-field': 'Choose a compatible document field.',
  'binding-fallback': 'Enter text for the field fallback.',
  'field-label': 'Enter a name for the new field.',
  'field-type': 'Choose a supported field type.',
  'no-conversion': 'There are no compatible block types to convert to.',
  'turn-into-type': 'Choose a compatible block type.',
  map: 'Choose a valid mapping between block fields.',
  'inspector-unavailable': 'Preview comparison is unavailable in the current editor.',
  'taste-surface': 'Choose the Email or TUI preview to compare stages.',
  'taste-stage': 'Choose a preview stage to compare.',
  'already-on-surface': 'This preview is already active.',
};

// A fixed native input slot gives BarkUI a real text field. Command text enters through DOM properties.
const MARKUP = `
<ui-dialog data-slot="agility-command-palette">
  <ui-dialog-backdrop data-slot="dialog-backdrop" hidden></ui-dialog-backdrop>
  <ui-dialog-content data-slot="dialog-content" aria-label="Commands" hidden>
    <ui-dialog-title data-slot="dialog-title">Commands</ui-dialog-title>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Filter commands</ui-field-label>
      <ui-input data-slot="input">
        <input data-slot="input" aria-label="Filter commands" autocomplete="off" data-autofocus>
      </ui-input>
    </ui-field>
    <div>
      <ul aria-label="Commands"></ul>
      <p role="status"></p>
    </div>
    <div data-dialog-actions></div>
  </ui-dialog-content>
</ui-dialog>`;

/** @param {string} reason */
function reasonText(reason) {
  return Object.hasOwn(REASONS, reason) ? REASONS[reason] : 'This command is unavailable for the current selection.';
}

/** @param {string | null} shortcut @param {boolean} mac */
function formatShortcut(shortcut, mac) {
  return shortcut?.split('+').map((key) => {
    if (mac && key === 'meta') return 'Cmd';
    const word = key[0].toUpperCase() + key.slice(1);
    return word.replace(/^(Arrow|Page)([a-z])/, (_, prefix, suffix) => prefix + suffix.toUpperCase());
  }).join('+') ?? '';
}

/** @param {Document} doc @param {string} label @param {() => void} onPress */
function createRow(doc, label, onPress) {
  const item = doc.createElement('li');
  const button = createChromeButton(doc, label, onPress);
  button.slot.setAttribute('aria-label', label);
  const keys = doc.createElement('kbd');
  button.slot.append(keys);
  item.append(button.host);
  return { item, button, keys };
}

/**
 * The host loads BarkUI's button, dialog and text-field parts. Sync with the current shell and selection.
 * Context shortcuts override the defaults. Supply inputs by command id to plan a choice directly, or use the
 * callback's choices to ask for the missing input. Ready commands carry their planned intent.
 * @param {Document} doc @param {{ onRunCommand: (command: Selection) => void }} options
 */
export function createCommandPalette(doc, { onRunCommand }) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(MARKUP, 'text/html');
  const root = /** @type {DialogPart} */ (doc.importNode(parsed.body.firstElementChild, true));
  const panel = /** @type {HTMLElement} */ (root.querySelector('ui-dialog-content'));
  const filter = panel.querySelector('input');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('p');
  const trigger = createChromeButton(doc, 'Commands', () => {
    trigger.slot.focus();
    open();
  });
  const dismiss = createChromeButton(doc, 'Close', close);
  trigger.slot.setAttribute('aria-haspopup', 'dialog');
  trigger.setDisabled(false);
  dismiss.setDisabled(false);
  root.prepend(trigger.host);
  panel.querySelector('[data-dialog-actions]').append(dismiss.host);

  /** @type {Map<string, ReturnType<typeof createRow> & { command: Command }>} */ const rows = new Map();
  /** @type {PaletteState} */ let state;

  const isOpen = () => root.api?.isOpen() ?? root.hasAttribute('open');

  function syncExpanded() {
    trigger.slot.setAttribute('aria-expanded', String(isOpen()));
  }

  /** @param {string} message */
  function announce(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  function filterRows() {
    const query = filter.value.trim().toLowerCase();
    let matches = false;
    for (const { item, command, keys } of rows.values()) {
      item.hidden = !`${command.label} ${keys.textContent}`.toLowerCase().includes(query);
      matches ||= !item.hidden;
    }
    announce(matches ? '' : 'No commands match your search.');
  }

  /** @param {boolean} next */
  function setOpen(next) {
    if (root.api) root.api.setOpen(next);
    else {
      root.toggleAttribute('open', next);
      panel.hidden = !next;
      if (next) filter.focus();
      else trigger.slot.focus();
    }
    syncExpanded();
  }

  function open() {
    if (isOpen()) return;
    filter.value = '';
    filterRows();
    setOpen(true);
  }

  function close() {
    if (isOpen()) setOpen(false);
  }

  /** @param {string} id */
  function run(id) {
    const row = rows.get(id);
    if (!isOpen() || !row?.command.enabled || row.item.hidden) return;
    const { profile, surface, context, inputs } = state;
    const input = inputs && Object.hasOwn(inputs, id) ? inputs[id] : undefined;
    const result = planShellCommand(profile, surface, context, { id }, input);
    if (result.ok === false) {
      // Binding and conversion need a caller-supplied choice before the planner can return an intent.
      const needsChoice = !input && (result.reason === 'binding-field' || result.reason === 'turn-into-type');
      if (!needsChoice) {
        announce(reasonText(result.reason));
        return;
      }
    }
    close();
    if (isOpen()) return;
    const { choices } = row.command;
    onRunCommand({ ...row.command, ...(choices && { choices: choices.slice() }),
      ...(result.ok && { intent: result.intent }) });
  }

  /** @param {PaletteState} [next] */
  function sync({ profile = 'page-builder', surface = 'web', context = {}, inputs,
    platform = doc.defaultView?.navigator.platform ?? '' } = {}) {
    const mac = /^(mac|darwin)/i.test(platform.trim());
    const { shortcuts } = context;
    const resolvedShortcuts = shortcuts && Object.fromEntries(Object.entries(shortcuts).map(([id, chord]) =>
      [id, typeof chord === 'string' ? chord.replace(/\bmod(?=\s*\+)/gi, mac ? 'Meta' : 'Ctrl') : chord]));
    const { commands } = resolveShellCommands(profile, surface, { ...context, shortcuts: resolvedShortcuts });
    state = { profile, surface, context, inputs };
    for (const command of commands) {
      const { id, enabled, disabledReason, shortcut } = command;
      const label = LABELS.get(id) ?? command.label;
      let row = rows.get(id);
      if (!row) {
        row = { ...createRow(doc, label, () => run(id)), command };
        rows.set(id, row);
        list.append(row.item);
      }
      row.command = { ...command, label };
      row.button.setDisabled(!enabled);
      const reason = enabled ? '' : reasonText(disabledReason);
      row.item.title = row.button.slot.title = reason;
      if (reason) row.button.slot.setAttribute('aria-description', reason);
      else row.button.slot.removeAttribute('aria-description');
      row.keys.textContent = formatShortcut(shortcut, mac);
      row.keys.hidden = !shortcut;
      if (shortcut) row.button.slot.setAttribute('aria-keyshortcuts', formatShortcut(shortcut, false));
      else row.button.slot.removeAttribute('aria-keyshortcuts');
    }
    filterRows();
  }

  filter.addEventListener('input', filterRows);
  // BarkUI emits before committing the change, including Escape and outside dismissal.
  root.addEventListener('openchange', () => queueMicrotask(syncExpanded));
  panel.addEventListener('keydown', (event) => {
    if (root.api || !isOpen() || event.defaultPrevented || event.isComposing || event.key !== 'Escape') return;
    event.preventDefault();
    close();
  });
  syncExpanded();
  sync();
  return { root, open, close, sync };
}
