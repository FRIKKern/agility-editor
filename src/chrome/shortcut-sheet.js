import { listProfileShortcuts } from '../core/shortcut-map.js';

// Both the dialog and the BarkUI button bind to the trigger's native button.
const MARKUP = `
<ui-dialog data-slot="dialog">
  <ui-dialog-trigger>
    <ui-button aria-label="Keyboard shortcuts">
      <button type="button" data-slot="button" aria-haspopup="dialog">Keyboard shortcuts</button>
    </ui-button>
  </ui-dialog-trigger>
  <ui-dialog-backdrop data-slot="dialog-backdrop" hidden></ui-dialog-backdrop>
  <ui-dialog-content data-slot="dialog-content" hidden>
    <ui-dialog-title data-slot="dialog-title">Keyboard shortcuts</ui-dialog-title>
    <div data-slot="agility-shortcut-groups"></div>
    <ui-dialog-close>
      <button type="button" data-slot="dialog-close">Close</button>
    </ui-dialog-close>
  </ui-dialog-content>
</ui-dialog>`;

/** @typedef {{ shortcut: string | null, commandId?: string, label?: string, scope?: 'shell' | 'editor',
 *   category?: string, requiresWrite?: boolean }} ShortcutEntry */
/** @typedef {{ shortcuts?: readonly ShortcutEntry[], readOnly?: boolean }} SheetState */
/** @typedef {HTMLElement & { open?: boolean, api?: { setOpen: (open: boolean) => boolean } }} Dialog */

const COMMAND_LABELS = new Map([
  ['open-command-palette', 'Open command palette'],
  ['new-field', 'New field'],
  ['bind-field', 'Bind to Document Field'],
  ['unbind-field', 'Unbind Document Field'],
  ['turn-into', 'Turn into'],
  ['inspect-taste', 'Compare preview stages'],
  ['switch-surface:web', 'Switch to Web'],
  ['switch-surface:email', 'Switch to Email'],
  ['switch-surface:tui', 'Switch to TUI'],
]);

/** @param {string} commandId */
function commandLabel(commandId) {
  const known = COMMAND_LABELS.get(commandId);
  if (known) return known;
  const words = commandId.replace(/^switch-surface:/, 'switch-to-').replace(/[-:]/g, ' ').replace(/\btui\b/g, 'TUI');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Shows shortcut help for the page builder by default. Accepts bindings from any shell profile or labeled entries.
 * Read-only mode keeps help available and omits editing shortcuts. Custom entries can set requiresWrite explicitly.
 * @param {Document} doc
 * @param {Pick<SheetState, 'shortcuts'>} [options]
 */
export function createShortcutSheet(doc, { shortcuts } = {}) {
  const terminal = doc.querySelector?.('[aria-controls=tui-preview][aria-keyshortcuts]');
  shortcuts ??= [...listProfileShortcuts('page-builder'), ...terminal ? [
    { label: 'Open Terminal', shortcut: terminal.getAttribute('aria-keyshortcuts').replace('Control+', 'Ctrl+') },
    { label: 'Return to Web from Terminal', shortcut: 'Esc' },
  ] : []];
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(MARKUP, 'text/html');
  const root = /** @type {Dialog} */ (doc.importNode(parsed.body.firstElementChild, true));
  const groups = root.querySelector('[data-slot="agility-shortcut-groups"]');
  let readOnly = false;

  /** @param {boolean} visible */
  function setOpen(visible) {
    if (root.isConnected && root.api) root.api.setOpen(visible);
    else if ('open' in root) root.open = visible;
    else root.toggleAttribute('default-open', visible);
  }

  /** @param {SheetState} state */
  function sync({ shortcuts: entries = shortcuts, readOnly: locked = readOnly }) {
    shortcuts = entries;
    readOnly = locked;
    const categories = new Map();
    const sections = doc.createDocumentFragment();
    for (const entry of entries) {
      const chord = entry.shortcut?.trim();
      const label = entry.label?.trim() || commandLabel(entry.commandId ?? '');
      const editing = entry.requiresWrite ?? (entry.scope === 'editor');
      if (!chord || !label || (readOnly && editing)) continue;

      const category = entry.category?.trim() || (entry.scope === 'editor' ? 'Editor' : 'Workspace');
      let list = categories.get(category);
      if (!list) {
        const section = doc.createElement('section');
        const title = doc.createElement('h3');
        title.textContent = category;
        list = doc.createElement('dl');
        section.append(title, list);
        sections.append(section);
        categories.set(category, list);
      }
      const term = doc.createElement('dt');
      term.textContent = label;
      const definition = doc.createElement('dd');
      const keys = doc.createElement('kbd');
      keys.textContent = chord.replace(/(^|\+)Meta\+/g, '$1Cmd+');
      definition.append(keys);
      list.append(term, definition);
    }
    if (!sections.hasChildNodes()) {
      const empty = doc.createElement('p');
      empty.textContent = 'No shortcuts available.';
      sections.append(empty);
    }
    groups.replaceChildren(sections);
  }

  sync({});
  return { root, open: () => setOpen(true), close: () => setOpen(false), sync };
}
