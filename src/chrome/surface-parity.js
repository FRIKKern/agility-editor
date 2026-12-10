import { blockNames } from './block-name.js';
import { createChromeButton } from './button.js';
import { own } from './mail-preview-view.js';
import { createSurfaceParity, directBlocks, proofNoteText, shortCopy, UNCHECKED } from './surface-parity-checks.js';
import { showLabels } from './show-label.js';
import { DEFAULT_TUI_COLS } from './tui-preview-panel.js';

/** @typedef {import('./surface-parity-checks.js').Difference} Difference */
/** @typedef {import('./surface-parity-checks.js').Parity} Parity */
/** @typedef {{ region: HTMLElement }} Preview */
/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

const NAMES = { email: 'Email', tui: 'Terminal' };
/** Where the Email panel lists what each mail app does with the page, beyond what it loses against Web. */
const CLIENTS = ' Mail apps are checked under Client support.';
/** @type {Parity} */
const FAILED = { state: 'failed', differences: [] };

/** @param {Parity} parity @param {string} name @param {string} where @param {string} more */
function longCopy({ state, differences: { length }, blocked }, name, where, more) {
  if (blocked) return `${name} can’t be built until the issues below are fixed.${more}`;
  if (state === 'differs') {
    const count = length === 1 ? 'One difference' : `${length} differences`;
    return `${count} between the saved Web page and ${name}${where}.${more}`;
  }
  return {
    matches: `No differences found by the ${name} checks${where}.${more}`,
    unchecked: `Save a page with blocks to compare it with ${name}.`,
    failed: `Could not compare the saved page with ${name}.`,
  }[state];
}

/** @param {Element} node @param {string} text */
function write(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Runs `work` once the browser is idle, so a save never waits on the email HTML or the terminal frame. Resolves once
 * `work` has run.
 * @param {Window | null} view @param {() => void} work @returns {Promise<void>}
 */
function whenIdle(view, work) {
  return new Promise((resolve) => {
    const run = () => {
      try { work(); } finally { resolve(); }
    };
    if (typeof view?.requestIdleCallback === 'function') view.requestIdleCallback(run, { timeout: 500 });
    else (view?.setTimeout ?? setTimeout)(run, 0);
  });
}

/**
 * Show, next to the surface switch, whether the saved page translates 1:1 to Email and to Terminal, and say at the
 * top of each preview region how. The status line is polite, and busy while a save is compared. Each region lists
 * its differences; Email points on to Client support. A difference naming a block gets a button that shows it on the
 * Web canvas.
 * @param {HTMLElement} bar the surface bar, holding the `ui-segmented-control`
 * @param {Record<'email' | 'tui', Preview>} previews
 * @param {(blockId: string, surface: 'email' | 'tui', difference: Difference) => void} showOnCanvas
 * @param {HTMLElement | null} [proofNote] where the Web proof shows surface differences
 */
export function mountSurfaceParity(bar, previews, showOnCanvas, proofNote) {
  const doc = bar.ownerDocument;
  const line = doc.createElement('p');
  line.dataset.slot = 'agility-surface-parity';
  line.setAttribute('aria-live', 'polite');
  line.setAttribute('aria-atomic', 'true');
  let revision = 0;
  /** The latest request; older comparisons still waiting to run are dropped. */
  let requests = 0;
  let terminalCols = DEFAULT_TUI_COLS;
  /** @type {ReadonlySet<string>} */ let terminalArt = new Set();
  /** @type {{ section: unknown, fields?: FieldTitles, compare: ReturnType<typeof createSurfaceParity> }} */
  let snapshot;
  /** @type {Promise<void>} */ let pending = Promise.resolve();
  /** Each block a row may name, by id: its canvas words, never the id. */
  /** @type {Map<string, string>} */ let blockLabels = new Map();
  /** @type {Map<unknown, unknown>} */ let blockTypes = new Map();
  /** @type {(ReturnType<typeof createChromeButton> & { blockId: string, difference: Difference })[]} */
  const buttons = [];

  const views = Object.entries(NAMES).map(([key, name], index) => {
    const surface = /** @type {'email' | 'tui'} */ (key);
    const more = surface === 'email' ? CLIENTS : '';
    const tag = doc.createElement('span');
    tag.dataset.surface = key;
    const status = doc.createElement('span');
    status.id = `surface-parity-${key}`;
    tag.append(`${name} · `, status);
    line.append(...(index ? ['; ', tag] : [tag]));
    bar.querySelector(`ui-segmented-control-item[value="${key}"]`)?.setAttribute('aria-describedby', status.id);

    const { region } = previews[surface];
    const box = doc.createElement('section');
    box.dataset.slot = 'agility-surface-differences';
    box.style.marginBlockEnd = 'calc(var(--ui-spacing, 0.25rem)*6)';
    const heading = doc.createElement('h3');
    heading.id = `${region.id}-differences`;
    heading.tabIndex = -1;
    heading.textContent = 'Differences from Web';
    box.setAttribute('aria-labelledby', heading.id);
    const summary = doc.createElement('p');
    const list = doc.createElement('ul');
    list.setAttribute('aria-labelledby', heading.id);
    box.append(heading, summary, list);
    // Before the preview panel, which the region appends when it first opens. The region puts the panel's controls
    // right after the note, above these rows, so rows filled when idle never move a control under the pointer.
    const note = region.querySelector(':scope > [role=status]');
    if (note) note.after(box);
    else region.append(box);
    return { key: surface, name, more, tag, status, summary, list, heading };
  });
  bar.querySelector('ui-segmented-control')?.after(line);

  /** @param {string} blockId @param {Difference} difference @param {'email' | 'tui'} surface */
  function showButton(blockId, difference, surface) {
    const atRevision = revision;
    const { label, name } = showLabels(blockLabels.get(blockId) ?? '', blockTypes.get(blockId));
    const button = createChromeButton(doc, name, () => {
      if (atRevision === revision && button.host.isConnected) showOnCanvas(blockId, surface, difference);
    });
    button.slot.textContent = label;
    button.slot.setAttribute('aria-label', name);
    button.slot.title = name;
    button.slot.style.cssText = 'box-sizing: border-box; max-width: 100%; height: auto;'
      + ' min-height: var(--bark-button-height); padding-block: var(--ui-spacing, 0.25rem); white-space: normal;'
      + ' overflow-wrap: anywhere; text-align: start;';
    // Restore focus as soon as the row is inserted, before BarkUI sets its tab order.
    button.slot.tabIndex = -1;
    buttons.push({ ...button, blockId, difference });
    return button.host;
  }

  /** @param {Difference} difference @param {'email' | 'tui'} surface */
  function item(difference, surface) {
    const { message, blockId } = difference;
    const row = doc.createElement('li');
    row.style.marginBlock = 'var(--ui-spacing, 0.25rem)';
    const text = doc.createElement('span');
    const label = blockId && blockLabels.get(blockId);
    text.textContent = label ? `${label} — ${message}` : message;
    text.style.overflowWrap = 'anywhere';
    row.append(text);
    if (label) row.append(' ', showButton(blockId, difference, surface));
    return row;
  }

  /** @param {typeof views[number]} view @param {Parity} current */
  function renderStatus(view, current) {
    const where = comparedAt(view.key);
    view.tag.dataset.parity = current.state;
    write(view.status, shortCopy(current, where));
    write(view.summary, longCopy(current, view.name, where, view.more));
  }

  const comparedAt = (key) => key === 'tui' ? ` at ${terminalCols} columns` : '';
  const focusedView = () => views.find(({ list }) => list.contains(doc.activeElement));

  /** @param {Parameters<typeof proofNoteText>[0]} parity @param {typeof views[number]} [focus] */
  function render(parity, focus) {
    const previous = focus && buttons.find(({ slot }) => slot.contains(doc.activeElement));
    revision++;
    buttons.length = 0;
    for (const view of views) {
      const current = parity[view.key];
      renderStatus(view, current);
      const rows = current.differences.map((difference) => item(difference, view.key));
      view.list.hidden = !rows.length;
      view.list.replaceChildren(...rows);
    }
    if (proofNote) {
      const text = proofNoteText(parity, terminalCols);
      if (proofNote.textContent !== text) {
        const notes = text ? text.split('\n').flatMap((finding, index) => {
          const note = doc.createElement('p');
          note.textContent = finding;
          return index ? ['\n', note] : [note];
        }) : [];
        proofNote.replaceChildren(...notes);
      }
    }
    line.removeAttribute('aria-busy');
    for (const button of buttons) button.setDisabled(false);
    if (focus) {
      const fresh = buttons.filter(({ slot }) => focus.list.contains(slot));
      const same = fresh.filter(({ blockId }) => blockId === previous?.blockId);
      const exact = same.find(({ difference }) => difference.message === previous?.difference.message
        && difference.fix === previous.difference.fix && difference.fieldIndex === previous.difference.fieldIndex);
      const target = exact?.slot ?? same[0]?.slot ?? fresh[0]?.slot ?? focus.heading;
      target.focus();
    }
  }

  function showFailure(focus = focusedView()) {
    revision++;
    buttons.length = 0;
    try {
      if (proofNote) write(proofNote, '');
      for (const view of views) {
        renderStatus(view, FAILED);
        view.list.hidden = true;
        view.list.textContent = '';
      }
      line.removeAttribute('aria-busy');
      focus?.heading.focus();
    } catch { /* the status is a courtesy; saving goes on */ }
  }

  function refresh() {
    if (!snapshot) return;
    const { section, fields, compare } = snapshot;
    const request = ++requests;
    try {
      revision++;
      for (const button of buttons) button.setDisabled(true);
      line.setAttribute('aria-busy', 'true');
      pending = whenIdle(doc.defaultView, () => {
        if (request !== requests) return;
        const focus = focusedView();
        try {
          const parity = compare(terminalCols, terminalArt);
          const blocks = directBlocks(section);
          blockLabels = blockNames(blocks, (block) => own(block, 'id'), parity.doc, fields, parity.gaps);
          blockTypes = new Map(blocks.map((block) => [own(block, 'id'), own(block, 'type')]));
          render(parity, focus);
        } catch {
          showFailure(focus);
        }
      });
    } catch { showFailure(); }
  }

  /** Resolves once the latest comparison has run, also when a newer request replaced the one waited on. */
  async function settled() {
    for (let wait; wait !== pending;) await (wait = pending);
  }

  render({ email: UNCHECKED, tui: UNCHECKED });

  return {
    line,
    focusDifferences(/** @type {'email' | 'tui'} */ key) {
      views.find((view) => view.key === key)?.heading.focus();
    },
    /** Compares again at `cols`, then settles. */
    setTerminalWidth(/** @type {number} */ cols) {
      if (cols !== terminalCols) {
        terminalCols = cols;
        refresh();
      }
      return settled();
    },
    setTerminalArt(/** @type {ReadonlySet<string>} */ ids) {
      if (terminalArt.size === ids.size && [...ids].every((id) => terminalArt.has(id))) return;
      terminalArt = ids;
      refresh();
    },
    /**
     * Takes a copy of the saved section now and compares it once the browser is idle, so the save never waits on it.
     * A later canvas edit counts once it is saved and synced. Never throws.
     */
    sync(/** @type {unknown} */ saved, /** @type {FieldTitles} */ titles) {
      if (previews.tui.region.hidden) terminalArt = new Set();
      try {
        const { section, fields } = structuredClone({ section: saved, fields: titles });
        snapshot = { section, fields, compare: createSurfaceParity(section, fields) };
      } catch {
        snapshot = undefined;
        requests++;
        showFailure();
        return;
      }
      refresh();
    },
    settled,
  };
}
