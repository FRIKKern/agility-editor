import { auditTuiFocus } from '../core/tui-flow.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { createChromeButton } from './button.js';
import { inspectSection, own } from './mail-preview-view.js';
import { project } from './tui-preview-panel.js';

/** @typedef {{ message: string, blockId?: string }} Difference */
/** @typedef {'matches' | 'differs' | 'unchecked' | 'failed'} ParityState */
/** @typedef {{ state: ParityState, differences: Difference[] }} Parity */
/** @typedef {{ region: HTMLElement }} Preview */

/** The narrow terminal is the compact kin of Web and Email (decision 0008), so parity is read at 80 columns. */
const COLS = 80;
const NAMES = { email: 'Email', tui: 'Terminal' };

/** @param {unknown} value @returns {value is string} */
const isId = (value) => typeof value === 'string' && value.trim().length > 0;

/** @param {unknown} section @returns {unknown[]} */
function directBlocks(section) {
  const blocks = own(section, 'blocks');
  return Array.isArray(blocks) ? Array.from({ length: blocks.length }, (_, i) => own(blocks, i)) : [];
}

/** @param {Difference[]} differences @returns {Parity} */
const result = (differences) => ({ state: differences.length ? 'differs' : 'matches', differences });

/** @type {Parity} */
const UNCHECKED = Object.freeze({ state: 'unchecked', differences: [] });

/**
 * The Email preview's own checkpoint findings: what the saved page loses or falls back on as an email.
 * @param {unknown} section @returns {Parity}
 */
function emailParity(section) {
  if (own(section, 'type') !== 'section') return UNCHECKED;
  const { findings } = inspectSection(section, undefined, directBlocks(section));
  return result(findings.map(({ message, blockId }) => (isId(blockId) ? { message, blockId } : { message })));
}

/**
 * The Terminal preview's own audit, at 80 columns: keyboard-order findings, then the frame check.
 * @param {unknown} section @returns {Parity}
 */
function tuiParity(section) {
  const blocks = /** @type {any[]} */ (directBlocks(section).filter((block) => isId(own(block, 'id'))));
  if (!blocks.length) return UNCHECKED;
  const sectionId = own(section, 'id');
  const tree = { ...(/** @type {object} */ (section)), type: 'section', id: isId(sectionId) ? sectionId : '', blocks };
  const options = { cols: COLS, readOnly: true };
  const { plan, panes, blocks: expected } = project(/** @type {any} */ (tree), options, undefined);
  /** @type {Difference[]} */
  const differences = auditTuiFocus(plan).map(({ blockId, message }) => ({ blockId, message }));
  const focusId = plan.focusOrder[0];
  let frame;
  try {
    frame = renderTuiFrame(panes, { cols: COLS, focusId });
  } catch {
    // The frame refuses a whole page when one pane cannot fit; draw each pane alone to name the blocks.
    for (const pane of panes) {
      try { renderTuiFrame([pane], { cols: COLS, focusId: pane.id }); } catch {
        differences.push({ blockId: pane.id, message: `Does not fit an ${COLS}-column terminal.` });
      }
    }
    if (!differences.length) differences.push({ message: 'Could not draw the terminal frame.' });
    return result(differences);
  }
  const ids = new Set(panes.map(({ id }) => id));
  for (const { path, message } of validateTuiFrame(frame, COLS, { blocks: expected, focusId })) {
    differences.push(ids.has(path) ? { blockId: path, message } : { message });
  }
  return result(differences);
}

/**
 * Whether a saved section translates 1:1 to each Tier 1 surface beside Web, read from the checks the Email and
 * Terminal previews already run. A check that throws marks its surface `failed`; this never throws.
 * @param {unknown} section
 * @returns {{ email: Parity, tui: Parity }}
 */
export function surfaceParity(section) {
  /** @param {(section: unknown) => Parity} check @returns {Parity} */
  const run = (check) => {
    try { return check(section); } catch { return { state: 'failed', differences: [] }; }
  };
  return { email: run(emailParity), tui: run(tuiParity) };
}

/** @param {Parity} parity */
function shortCopy({ state, differences: { length } }) {
  if (state === 'differs') return `${length} ${length === 1 ? 'difference' : 'differences'}`;
  return { matches: 'matches', unchecked: 'not checked yet', failed: 'could not check' }[state];
}

/** @param {Parity} parity @param {string} name */
function longCopy({ state, differences: { length } }, name) {
  if (state === 'differs') {
    return `${length === 1 ? 'One difference' : `${length} differences`} between the saved Web page and ${name}.`;
  }
  return {
    matches: `No differences: the saved page translates 1:1 to ${name}.`,
    unchecked: `Save a page with blocks to compare it with ${name}.`,
    failed: `Could not compare the saved page with ${name}.`,
  }[state];
}

/** @param {Element} node @param {string} text */
function write(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Show, next to the surface switch, whether the saved page translates 1:1 to Email and to Terminal, and list the
 * differences at the top of each preview region. Each surface item is described by its status; the status line is
 * polite. A difference that names a block on the page gets a button that shows the block on the Web canvas.
 * @param {HTMLElement} bar the surface bar, holding the `ui-segmented-control`
 * @param {Record<'email' | 'tui', Preview>} previews
 * @param {(blockId: string) => void} showOnCanvas switches to Web and selects the block
 */
export function mountSurfaceParity(bar, previews, showOnCanvas) {
  const doc = bar.ownerDocument;
  const line = doc.createElement('p');
  line.dataset.slot = 'agility-surface-parity';
  line.setAttribute('aria-live', 'polite');
  line.setAttribute('aria-atomic', 'true');
  let revision = 0;
  /** @type {Set<string>} */ let blockIds = new Set();

  const views = Object.entries(NAMES).map(([key, name], index) => {
    const tag = doc.createElement('span');
    tag.dataset.surface = key;
    const status = doc.createElement('span');
    status.id = `surface-parity-${key}`;
    tag.append(`${name} · `, status);
    line.append(...(index ? ['; ', tag] : [tag]));
    bar.querySelector(`ui-segmented-control-item[value="${key}"]`)?.setAttribute('aria-describedby', status.id);

    const { region } = previews[/** @type {'email' | 'tui'} */ (key)];
    const box = doc.createElement('section');
    box.dataset.slot = 'agility-surface-differences';
    box.style.marginBlockEnd = 'calc(var(--ui-spacing, 0.25rem)*6)';
    const heading = doc.createElement('h3');
    heading.id = `${region.id}-differences`;
    heading.textContent = 'Differences from Web';
    box.setAttribute('aria-labelledby', heading.id);
    const summary = doc.createElement('p');
    const list = doc.createElement('ul');
    list.setAttribute('aria-labelledby', heading.id);
    box.append(heading, summary, list);
    // Before the preview panel, which the region appends when it first opens.
    const note = region.querySelector(':scope > [role=status]');
    if (note) note.after(box);
    else region.append(box);
    return { key, name, tag, status, summary, list };
  });
  bar.querySelector('ui-segmented-control')?.after(line);

  /** @param {Difference} difference @param {number} atRevision */
  function item({ message, blockId }, atRevision) {
    const row = doc.createElement('li');
    const text = doc.createElement('span');
    text.textContent = blockId ? `Block ${blockId}: ${message}` : message;
    text.style.overflowWrap = 'anywhere';
    row.append(text);
    if (blockId && blockIds.has(blockId)) {
      const name = `Show block ${blockId} on the Web canvas`;
      const button = createChromeButton(doc, name, () => {
        if (atRevision === revision && row.isConnected) showOnCanvas(blockId);
      });
      button.slot.textContent = 'Show on canvas';
      button.slot.title = name;
      button.setDisabled(false);
      row.append(' ', button.host);
    }
    return row;
  }

  /** @param {{ email: Parity, tui: Parity }} parity */
  function render(parity) {
    revision++;
    for (const view of views) {
      const current = parity[/** @type {'email' | 'tui'} */ (view.key)];
      view.tag.dataset.parity = current.state;
      write(view.status, shortCopy(current));
      write(view.summary, longCopy(current, view.name));
      view.list.hidden = !current.differences.length;
      view.list.replaceChildren(...current.differences.map((difference) => item(difference, revision)));
    }
  }

  render({ email: UNCHECKED, tui: UNCHECKED });

  return {
    line,
    /** Compares a copy of the saved section; a later canvas edit counts once it is saved and synced. Never throws. */
    sync(/** @type {unknown} */ saved) {
      try {
        let copy;
        try { copy = structuredClone(saved); } catch {
          const failed = { state: /** @type {ParityState} */ ('failed'), differences: [] };
          blockIds = new Set();
          return render({ email: failed, tui: failed });
        }
        const ids = directBlocks(copy).map((block) => own(block, 'id')).filter(isId);
        blockIds = new Set(ids.filter((id, i) => ids.indexOf(id) === i && ids.lastIndexOf(id) === i));
        render(surfaceParity(copy));
      } catch { /* the status is a courtesy; saving goes on */ }
    },
  };
}
