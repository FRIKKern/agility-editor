import { planShellCommand, resolveShellCommands } from '../core/shell-commands.js';
import { createChromeButton } from './button.js';

/** @import {Command, Context, Input, Intent, Profile, Surface} from '../core/shell-commands.js' */
/** @typedef {Command & { intent?: Intent }} Selection */
/** @typedef {ReturnType<typeof createRow>} Row */
/** @typedef {{profile?: Profile, surface?: Surface, context?: Context,
 *   platform?: string, inputs?: Readonly<Record<string, Input>>}} State */
/** @typedef {{isOpen: () => boolean, setOpen: (open: boolean) => void}} DialogAPI */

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
  <ui-dialog-backdrop hidden></ui-dialog-backdrop>
  <ui-dialog-content data-slot="dialog-content" aria-label="Commands" hidden>
    <ui-dialog-title>Commands</ui-dialog-title>
    <ui-command data-slot="command" auto-highlight="false">
      <ui-field>
        <ui-field-label>Filter commands</ui-field-label>
        <ui-command-input>
          <input data-slot="command-input" role="combobox" aria-autocomplete="list"
            aria-label="Filter commands" autocomplete="off" data-autofocus>
        </ui-command-input>
      </ui-field>
      <ui-command-list data-slot="command-list" role="listbox" aria-label="Commands"></ui-command-list>
      <ui-command-status role="status"></ui-command-status>
    </ui-command>
    <div data-dialog-actions></div>
  </ui-dialog-content>
</ui-dialog>`;

const reasonText = (reason) => REASONS[reason] ?? 'This command is unavailable.';

const DISPLAY_KEYS = {
  Control: 'Ctrl', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  PageUp: 'Page Up', PageDown: 'Page Down',
};
const ARIA_KEYS = new Map();
for (const [key, label] of Object.entries(DISPLAY_KEYS)) {
  ARIA_KEYS.set(key.toLowerCase(), key);
  ARIA_KEYS.set(label.toLowerCase(), key);
}
for (const key of ['CapsLock', 'NumLock', 'ScrollLock']) ARIA_KEYS.set(key.toLowerCase(), key);

function ariaShortcut(shortcut) {
  return shortcut?.split('+').map((key) => ARIA_KEYS.get(key) ?? key[0].toUpperCase() + key.slice(1)).join('+') ?? '';
}

function displayShortcut(aria, mac) {
  return aria.split('+').map((key) => {
    if (key === 'Meta') return mac ? 'Cmd' : 'Super';
    if (key === 'Alt' && mac) return 'Option';
    return DISPLAY_KEYS[key] ?? key;
  }).join('+');
}

/** @param {Document} doc @param {Command} command */
function createRow(doc, command, run) {
  const item = doc.createElement('ui-command-item');
  item.setAttribute('value', command.id);
  item.setAttribute('data-slot', 'command-item');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', 'false');
  item.textContent = command.label;
  const keys = doc.createElement('kbd');
  keys.setAttribute('aria-hidden', 'true');
  item.append(keys);
  item.addEventListener('mousedown', (event) => event.preventDefault());
  item.addEventListener('click', () => run(command.id));
  return { item, keys, command };
}

let paletteId = 0;
const available = (/** @type {Row} */ row) => row?.command.enabled && !row.item.hidden;
const matches = (row, query) => row && `${row.command.label} ${row.keys.textContent}`.toLowerCase().includes(query);

/** @param {Document} doc @param {{ onRunCommand: (command: Selection) => void }} options */
export function createCommandPalette(doc, { onRunCommand }) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const { body } = new Parser().parseFromString(MARKUP, 'text/html');
  const root = /** @type {HTMLElement & {api?: DialogAPI}} */ (doc.importNode(body.firstElementChild, true));
  const panel = /** @type {HTMLElement} */ (root.querySelector('ui-dialog-content'));
  const part = /** @type {HTMLElement & {value?: string, query?: string,
    filter?: (item: {value: string}, query: string) => boolean}} */ (root.querySelector('ui-command'));
  const filter = panel.querySelector('input');
  const list = panel.querySelector('ui-command-list');
  const status = panel.querySelector('ui-command-status');
  const prefix = `agility-commands-${++paletteId}`;
  const listId = `${prefix}-list`;
  part.id = prefix;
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
  /** @type {State} */ let state;

  // Agility drives the highlight.
  part.filter = ({ value }, query) => matches(rows.get(value), query.trim().toLowerCase());
  part.addEventListener('valuechange', (event) => event.preventDefault());
  const isOpen = () => root.api?.isOpen() ?? root.hasAttribute('open');

  function syncExpanded() {
    const expanded = String(isOpen());
    for (const control of [trigger.slot, filter]) control.setAttribute('aria-expanded', expanded);
  }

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
    part.value = next?.command.id ?? null;
    if (next) filter.setAttribute('aria-activedescendant', next.item.getAttribute('id'));
    else filter.removeAttribute('aria-activedescendant');
  }

  function filterRows(reset = true) {
    const query = filter.value.trim().toLowerCase();
    part.query = filter.value;
    const items = [...rows.values()];
    for (const row of items) row.item.hidden = !matches(row, query);
    const first = items.find(available);
    if (reset || !available(active)) highlight(first);
    const found = query ? items.some(({ item }) => !item.hidden) : first;
    announce(found ? '' : query ? 'No matching commands.' : 'No commands available.');
  }

  function setOpen(next) {
    if (root.api) root.api.setOpen(next);
    else {
      root.toggleAttribute('open', next);
      panel.hidden = !next;
      (next ? filter : trigger.slot).focus();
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

  function run(id) {
    const row = rows.get(id);
    if (!isOpen() || !row || !available(row)) return;
    const { profile, surface, context, inputs } = state;
    const input = Object.hasOwn(inputs ?? {}, id) ? inputs[id] : undefined;
    const result = planShellCommand(profile, surface, context, { id }, input);
    if (result.ok === false && (input || !['binding-field', 'turn-into-type'].includes(result.reason))) {
      announce(reasonText(result.reason));
      return;
    }
    close();
    if (isOpen()) return;
    const { choices } = row.command;
    onRunCommand({ ...row.command, ...(choices && { choices: choices.slice() }),
      ...(result.ok && { intent: result.intent }) });
  }

  /** @param {State} [next] */
  function sync({ profile = 'page-builder', surface = 'web', context = {}, inputs,
    platform = doc.defaultView?.navigator.platform ?? '' } = {}) {
    const mac = /^(mac|darwin)/i.test(platform.trim());
    const chords = Object.fromEntries(Object.entries(context.shortcuts ?? {}).map(([id, chord]) =>
      [id, typeof chord === 'string' ? chord.replace(/\bmod(?=\s*\+)/gi, mac ? 'Meta' : 'Ctrl') : chord]));
    const { commands } = resolveShellCommands(profile, surface, { ...context, shortcuts: chords });
    state = { profile, surface, context, inputs };
    for (const resolved of commands) {
      const { id, enabled, disabledReason, shortcut } = resolved;
      const command = { ...resolved, label: LABELS.get(id) ?? resolved.label };
      let row = rows.get(id);
      if (!row) {
        row = createRow(doc, command, run);
        row.item.setAttribute('id', `${prefix}-option-${id}`);
        rows.set(id, row);
        list.append(row.item);
      }
      row.command = command;
      const { item, keys } = row;
      for (const attr of ['disabled', 'data-disabled']) item.toggleAttribute(attr, !enabled);
      item.setAttribute('aria-disabled', String(!enabled));
      item.title = enabled ? '' : reasonText(disabledReason);
      if (item.title) item.setAttribute('aria-description', item.title);
      else item.removeAttribute('aria-description');
      const aria = ariaShortcut(shortcut);
      keys.textContent = displayShortcut(aria, mac);
      keys.hidden = !aria;
      if (aria) item.setAttribute('aria-keyshortcuts', aria);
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
  // BarkUI emits openchange before updating its state.
  root.addEventListener('openchange', () => queueMicrotask(syncExpanded));
  panel.addEventListener('keydown', (event) => {
    if (!isOpen() || event.defaultPrevented || event.isComposing || event.key !== 'Escape') return;
    event.preventDefault();
    close();
  }, true);
  syncExpanded();
  sync();
  return { root, open, close, sync };
}
