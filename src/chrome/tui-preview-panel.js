import { auditTuiFocus, moveTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { frameWords } from '../model/bound-display.js';
import { paneDestination } from '../ops/tui-destination.js';
import { paneDetail, renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { hasText } from '../ops/tui-title.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { createChromeButton } from './button.js';
import { frameStyle } from './tui-frame-style.js';

export const DEFAULT_TUI_COLS = 80;
export const TUI_WIDTHS = Object.freeze([DEFAULT_TUI_COLS, 100, 120]);

let hintCount = 0;

/** @param {string} hintId */
const panelMarkup = (hintId) => `
<section data-slot="agility-tui-preview-panel" aria-label="Terminal preview">
  <ui-field data-slot="field">
    <ui-field-label data-slot="field-label">Terminal width</ui-field-label>
    <ui-segmented-control data-slot="segmented-control" aria-label="Terminal width" value="${DEFAULT_TUI_COLS}"
      style="flex-wrap: wrap;">
      <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
      ${TUI_WIDTHS.map((n) => `<ui-segmented-control-item data-slot="segmented-control-item"
        value="${n}" aria-label="${n} columns">${n} cols</ui-segmented-control-item>`).join('')}
    </ui-segmented-control>
    <ui-field-description data-slot="field-description">Characters per line in the preview.</ui-field-description>
  </ui-field>
  <p data-slot="agility-tui-focus" aria-live="polite" aria-atomic="true"></p>
  <div data-slot="agility-tui-focus-actions" role="group" aria-label="Preview block navigation"></div>
  <p id="${hintId}"
    data-slot="agility-tui-hint">Use Tab or arrow keys in the preview to step through blocks.</p>
  <pre data-slot="agility-tui-frame" role="region" tabindex="-1" aria-label="Rendered terminal preview"
    aria-describedby="${hintId}" style="${frameStyle(DEFAULT_TUI_COLS)}"></pre>
  <p data-slot="agility-tui-audit" role="status" aria-live="polite"></p>
</section>`;

/** @typedef {Parameters<typeof planTuiFlow>[0]} WebSection */
/** @typedef {WebSection['blocks'][number]} Block */
/** @typedef {Partial<Pick<WebSection, 'id' | 'type' | 'layout' | 'readOnly'>> & {
 *   blocks?: readonly (Block | null | undefined)[] }} Section */
/** @typedef {{ section?: Section | null, selectedBlockId?: string | null, frame?: string,
 *   readOnly?: boolean, focusLinks?: unknown }} PreviewState */
/** @typedef {NonNullable<ReturnType<typeof moveTuiFocus>>} Focus */

/** @param {Block} block */
const hasId = (block) => typeof block?.id === 'string' && block.id.trim().length > 0;

/** @param {Element} node @param {string} text */
function writeText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** @param {string} subject @param {number} count */
function auditSummary(subject, count) {
  if (!count) return `${subject} looks good.`;
  return `${subject} needs review (${count} ${count === 1 ? 'issue' : 'issues'}).`;
}

/** @param {WebSection} section @param {Parameters<typeof planTuiFlow>[1]} options @param {unknown} links */
export function project(section, options, links) {
  const plan = planTuiFlow(section, options);
  const { nodes } = transformWebToTui(section, options);
  const panes = nodes.map((pane) => {
    const { block, fallback } = pane;
    const words = fallback && frameWords({ ...block, src: fallback.src });
    return words ? { ...pane, fallback: { ...fallback, alt: words } } : pane;
  });
  const byId = new Map(panes.map((pane) => [pane.id, pane]));
  const blocks = plan.readingOrder.map((id) => {
    const pane = byId.get(id), { fieldKey, fallback, title } = pane;
    // A callout's title and body and a quote's attribution are each required, so a pane that drops one differs.
    return { id, fieldKey, figure: fallback?.kind === 'media', detail: paneDetail(pane),
      destination: paneDestination(pane),
      ...(title === '' && { label: title }) };
  });
  return { plan, panes, blocks, byId, linkIssues: auditTuiFocus(plan, links).length };
}

/**
 * Preview the direct blocks of the host's active section. Sync can supply a selected block and custom links to audit.
 * @param {Document} doc
 * @param {{ onSelectBlock?: (blockId: string) => void, onWidthChange?: (cols: number) => void }} [options]
 */
export function createTuiPreviewPanel(doc, { onSelectBlock, onWidthChange } = {}) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const hintId = `agility-tui-preview-hint-${++hintCount}`;
  const parsed = new Parser().parseFromString(panelMarkup(hintId), 'text/html');
  const element = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const widthField = element.querySelector('ui-field');
  const width = widthField.querySelector('ui-segmented-control');
  const summary = /** @type {HTMLElement} */ (element.querySelector('[data-slot="agility-tui-focus"]'));
  const actions = element.querySelector('[data-slot="agility-tui-focus-actions"]');
  const pre = element.querySelector('pre');
  const status = element.querySelector('[role="status"]');

  let cols = DEFAULT_TUI_COLS;
  let destroyed = false;
  let selectBlock = onSelectBlock;
  /** @type {PreviewState | null} */ let state = null;
  /** @type {ReturnType<typeof project> | null} */ let preview = null;
  /** @type {Focus | null} */ let focus = null;
  /** The section, block and width last revealed, so a re-sync keeps the reader's own scroll. */
  /** @type {string | null} */ let revealed = null;

  /** @param {ReturnType<typeof createChromeButton>} button */
  const ownsButton = (button) => !destroyed && element.isConnected && actions.parentNode === element &&
    button.host.parentNode === actions && button.slot.parentNode === button.host;
  const previous = createChromeButton(doc, 'Previous block', () => {
    if (ownsButton(previous)) move('ArrowUp');
  });
  previous.slot.title = 'Previous block (Shift+Tab or Up arrow)';
  const next = createChromeButton(doc, 'Next block', () => {
    if (ownsButton(next)) move('ArrowDown');
  });
  next.slot.title = 'Next block (Tab or Down arrow)';
  actions.append(previous.host, next.host);

  /** @param {string} message */
  function clear(message) {
    preview = null;
    focus = null;
    previous.setDisabled(true);
    next.setDisabled(true);
    pre.tabIndex = -1;
    pre.hidden = true;
    summary.hidden = true;
    writeText(pre, '');
    delete pre.dataset.focusBlock;
    writeText(summary, '');
    writeText(status, message);
    revealed = null;
  }

  function render() {
    const { plan, panes, blocks, byId, linkIssues } = preview;
    const focusId = focus.blockId;
    const { title, block, fallback } = byId.get(focusId);
    const name = [title, block.label, block.name, fallback?.alt].find((word) => word !== focusId && hasText(word));
    const index = plan.focusOrder.indexOf(focusId) + 1;
    previous.setDisabled(!plan.focusLinks[focusId].previous);
    next.setDisabled(!plan.focusLinks[focusId].next);
    summary.hidden = false;
    const position = `${index} of ${plan.focusOrder.length}`;
    writeText(summary, name ? `Focused: ${name} (${position})` : `Focused: block ${position}`);
    const links = auditSummary('Keyboard order', linkIssues);
    let frame;
    let audit;
    try {
      frame = renderTuiFrame(panes, { cols, focusId });
      audit = auditSummary('Terminal layout', validateTuiFrame(frame, cols, { blocks, focusId }).length);
    } catch {
      frame = '';
      audit = 'Could not render the terminal preview.';
    }
    pre.hidden = frame === '';
    pre.tabIndex = pre.hidden ? -1 : 0;
    writeText(pre, frame);
    pre.dataset.focusBlock = focusId;
    writeText(status, `${links} ${audit}`);
    const key = `${state?.section?.id ?? ''}\n${focusId}\n${cols}`;
    if (frame && key !== revealed && reveal(frame.split('\n'), panes.findIndex(({ id }) => id === focusId))) {
      revealed = key;
    }
  }

  /**
   * Scroll the 24-line frame by the fewest lines that show the whole focused pane, the rule moveTuiFocus applies to
   * the plan's grid rows. A taller pane starts at its top border. The frame draws panes in `panes` order.
   * Returns false while the frame has no layout yet, so the next render tries again.
   * @param {string[]} lines @param {number} index @returns {boolean}
   */
  function reveal(lines, index) {
    const line = pre.scrollHeight / lines.length;
    const view = pre.clientHeight;
    if (!(line > 0 && view > 0)) return false;
    if (view >= pre.scrollHeight) return true;
    let pane = -1;
    const start = lines.findIndex((text) => text.startsWith('┌') && ++pane === index);
    const end = start + lines.slice(start).findIndex((text) => text.startsWith('└'));
    const top = Math.min(start * line, Math.max(pre.scrollTop, (end + 1) * line - view));
    if (start >= 0 && top !== pre.scrollTop) pre.scrollTop = top;
    return true;
  }

  /** @param {string | null} preferredId */
  function rebuild(preferredId) {
    const section = state?.section;
    if (!section) return clear('Select a section to preview it in the terminal.');
    const blocks = Array.isArray(section.blocks) ? section.blocks.filter(hasId) : [];
    if (!blocks.length) return clear('This section has no blocks to preview.');
    const options = { cols, frame: state.frame, readOnly: state.readOnly };
    try {
      preview = project({ ...section, type: 'section', id: section.id ?? '', blocks }, options, state.focusLinks);
    } catch {
      return clear('Could not build a terminal preview for this section.');
    }
    const { plan } = preview;
    const from = preferredId !== null && preview.byId.has(preferredId) ? plan.focusLinks[preferredId].previous : null;
    focus = moveTuiFocus(plan, 'Tab', { blockId: from, scrollTop: focus?.scrollTop });
    render();
  }

  /** @param {string} key @param {KeyboardEvent} [event] */
  function move(key, event) {
    if (destroyed || !element.isConnected || !preview) return;
    const destination = moveTuiFocus(preview.plan, key, focus);
    if (!destination?.blockId) return;
    event?.preventDefault();
    if (destination.blockId === focus.blockId) return;
    focus = destination;
    render();
    // The host may have removed the target since sync, or may sync again inside the callback.
    const blocks = state.section?.blocks;
    if (Array.isArray(blocks) && blocks.some((block) => block?.id === destination.blockId)) {
      selectBlock?.(destination.blockId);
    }
  }

  /** @param {KeyboardEvent} event */
  function onKey(event) {
    if (pre.parentNode !== element || event.defaultPrevented || event.isComposing) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (key === 'Tab') move(event.shiftKey ? 'Shift+Tab' : key, event);
    else if (key === 'ArrowDown' || key === 'ArrowUp') move(key, event);
  }

  /** @param {Event} event */
  function onWidth(event) {
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (destroyed || !element.isConnected ||
      widthField.parentNode !== element || width.parentNode !== widthField) return;
    const selected = TUI_WIDTHS.find((width) => String(width) === value);
    if (selected === undefined || selected === cols) return;
    cols = selected;
    pre.setAttribute('style', frameStyle(cols));
    rebuild(focus?.blockId ?? null);
    onWidthChange?.(cols);
  }

  /** @param {PreviewState | null} [nextState] */
  function sync(nextState) {
    if (destroyed) return;
    const oldSection = state?.section;
    const newSection = nextState?.section;
    const sameSection = (oldSection?.id ?? oldSection) === (newSection?.id ?? newSection);
    if (!sameSection) focus = null;
    state = nextState ?? null;
    rebuild(state?.selectedBlockId ?? focus?.blockId ?? null);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    selectBlock = undefined;
    state = null;
    width.removeEventListener('valuechange', onWidth);
    pre.removeEventListener('keydown', onKey);
    element.remove();
    clear('');
  }

  width.addEventListener('valuechange', onWidth);
  pre.addEventListener('keydown', onKey);
  sync();
  return { element, sync, destroy };
}
