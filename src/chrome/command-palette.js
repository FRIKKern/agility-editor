import { planShellCommand, resolveShellCommands } from '../core/shell-commands.js';
import { createChromeButton } from './button.js';

/** @import {Command, Context, Input, Intent, Profile, Surface} from '../core/shell-commands.js' */
/** @typedef {Command & { intent?: Intent }} Selection */
/** @typedef {ReturnType<typeof createRow> & { command: Command }} Row */
/** @typedef {{ profile?: Profile, surface?: Surface, context?: Context,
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
  'read-only': 'This content is read-only.',
  'field-binding-unavailable': 'Field binding is unavailable in the current editor.',
  'inline-field-unavailable': 'Field creation is unavailable in the current editor.',
  'already-bound': 'The selected block already has a field binding.',
  'not-bound': 'The selected block has no field binding.',
  'field-schema': 'Document field definitions are needed to bind a field.',
  'field-state': 'Document fields and values are unavailable.',
  'no-compatible-fields': 'There are no compatible document fields.',
  'binding-type': 'This field type and block type do not work together.',
  'binding-value': 'The selected block has no compatible field value.',
  'binding-field': 'Choose a compatible document field.',
  'binding-fallback': 'Enter fallback text for this field.',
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

const MARKUP = `
<ui-dialog data-slot="agility-command-palette">
  <ui-dialog-backdrop data-slot="dialog-backdrop" hidden></ui-dialog-backdrop>
  <ui-dialog-content data-slot="dialog-content" aria-label="Commands" hidden>
    <ui-dialog-title data-slot="dialog-title">Commands</ui-dialog-title>
    <ui-field data-slot="field">
      <ui-field-label data-slot="field-label">Filter commands</ui-field-label>
      <ui-input data-slot="input">
        <input data-slot="input" role="combobox" aria-autocomplete="list"
          aria-label="Filter commands" autocomplete="off" data-autofocus>
      </ui-input>
    </ui-field>
    <ul data-slot="command-list" role="listbox" aria-label="Commands"></ul>
    <p role="status"></p>
    <div data-dialog-actions></div>
  </ui-dialog-content>
</ui-dialog>`;

/** @param {string} reason */
function reasonText(reason) {
  return Object.hasOwn(REASONS, reason) ? REASONS[reason] : 'This command is unavailable for the current selection.';
}

const ARIA_KEYS = new Map(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']
  .map((key) => [key.toLowerCase(), key]));
ARIA_KEYS.set('ctrl', 'Control');
const DISPLAY_KEYS = new Map([
  ['Control', 'Ctrl'], ['ArrowUp', 'Up'], ['ArrowDown', 'Down'], ['ArrowLeft', 'Left'], ['ArrowRight', 'Right'],
  ['PageUp', 'Page Up'], ['PageDown', 'Page Down'],
]);

/** @param {string | null} shortcut */
function formatAriaShortcut(shortcut) {
  return shortcut?.split('+').map((key) => {
    const lower = key.toLowerCase();
    return ARIA_KEYS.get(lower) ?? lower[0].toUpperCase() + lower.slice(1);
  }).join('+') ?? '';
}

/** @param {string | null} shortcut @param {boolean} mac */
function formatDisplayShortcut(shortcut, mac) {
  return formatAriaShortcut(shortcut).split('+').map((key) => {
    if (key === 'Meta') return mac ? 'Cmd' : 'Super';
    if (key === 'Alt' && mac) return 'Option';
    return DISPLAY_KEYS.get(key) ?? key;
  }).join('+');
}

/** @param {Document} doc @param {string} id @param {string} label @param {() => void} onPress */
function createRow(doc, id, label, onPress) {
  const item = doc.createElement('li');
  item.setAttribute('id', id);
  item.setAttribute('data-slot', 'command-item');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', 'false');
  item.textContent = label;
  const keys = doc.createElement('kbd');
  keys.setAttribute('aria-hidden', 'true');
  item.append(keys);
  item.addEventListener('mousedown', (event) => event.preventDefault());
  item.addEventListener('click', onPress);
  return { item, keys };
}

let paletteId = 0;
/** @param {Row} row */
const available = ({ item, command }) => !item.hidden && command.enabled;

/**
 * Sync with the current shell and selection. Ready commands carry their intent.
 * Supply inputs by command id or use the callback's choices to ask for missing input.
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
  const listId = `agility-commands-${++paletteId}`;
  list.setAttribute('id', listId);
  filter.setAttribute('aria-controls', listId);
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

  /** @type {Map<string, Row>} */ const rows = new Map();
  /** @type {Row | undefined} */ let active;
  /** @type {PaletteState} */ let state;

  const isOpen = () => root.api?.isOpen() ?? root.hasAttribute('open');

  function syncExpanded() {
    const expanded = String(isOpen());
    for (const control of [trigger.slot, filter]) control.setAttribute('aria-expanded', expanded);
  }

  /** @param {string} message */
  function announce(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  /** @param {Row} [next] */
  function highlight(next) {
    if (active === next) return;
    for (const row of [active, next]) {
      if (!row) continue;
      row.item.toggleAttribute('data-highlighted', row === next);
      row.item.setAttribute('aria-selected', String(row === next));
    }
    active = next;
    if (next) filter.setAttribute('aria-activedescendant', next.item.getAttribute('id'));
    else filter.removeAttribute('aria-activedescendant');
  }

  function filterRows(reset = true) {
    const query = filter.value.trim().toLowerCase();
    let matches = false;
    for (const { item, command, keys } of rows.values()) {
      item.hidden = !`${command.label} ${keys.textContent}`.toLowerCase().includes(query);
      matches ||= !item.hidden;
    }
    if (reset || !active || !available(active)) highlight([...rows.values()].find(available));
    announce(matches ? '' : query ? 'No matching commands.' : 'No commands available.');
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
    if (!isOpen() || !row || !available(row)) return;
    const { profile, surface, context, inputs } = state;
    const input = inputs && Object.hasOwn(inputs, id) ? inputs[id] : undefined;
    const result = planShellCommand(profile, surface, context, { id }, input);
    if (result.ok === false) {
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
        row = { ...createRow(doc, `${listId}-${id}`, label, () => run(id)), command };
        rows.set(id, row);
        list.append(row.item);
      }
      row.command = { ...command, label };
      const { item, keys } = row;
      item.toggleAttribute('data-disabled', !enabled);
      item.setAttribute('aria-disabled', String(!enabled));
      item.title = enabled ? '' : reasonText(disabledReason);
      if (enabled) item.removeAttribute('aria-description');
      else item.setAttribute('aria-description', item.title);
      keys.textContent = formatDisplayShortcut(shortcut, mac);
      keys.hidden = !shortcut;
      if (shortcut) item.setAttribute('aria-keyshortcuts', formatAriaShortcut(shortcut));
      else item.removeAttribute('aria-keyshortcuts');
    }
    filterRows(false);
  }

  filter.addEventListener('input', () => filterRows());
  filter.addEventListener('keydown', (event) => {
    if (!isOpen() || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey
      || event.metaKey || event.shiftKey) return;
    const { key } = event;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(key)) return;
    event.preventDefault();
    if (key === 'Enter') {
      if (active) run(active.command.id);
      return;
    }
    const enabled = [...rows.values()].filter(available);
    if (!enabled.length) return;
    const i = enabled.indexOf(active);
    const next = key === 'Home' ? enabled[0] : key === 'End' ? enabled.at(-1)
      : key === 'ArrowDown' ? enabled[(i + 1) % enabled.length] : enabled.at(Math.max(i, 0) - 1);
    highlight(next);
    next.item.scrollIntoView?.({ block: 'nearest' });
  });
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
