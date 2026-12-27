import { moveTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { readBands } from '../ops/tui-bands.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { createChromeButton } from './button.js';
import { holdHeight } from './hold-height.js';
import { createTuiFigures } from './tui-figures.js';
import { frameStyle } from './tui-frame-style.js';
import { leftOut, paneFocusName, project } from './tui-project.js';

export { leftOut, project };

export const DEFAULT_TUI_COLS = 80;
export const TUI_WIDTHS = Object.freeze([DEFAULT_TUI_COLS, 100, 120]);

let hintCount = 0;

/** @param {string} hintId */
const panelMarkup = (hintId) => `
<section data-slot="agility-tui-preview-panel" aria-label="Terminal preview">
  <ui-field data-slot="field" style="--bark-field-width: fit-content">
    <ui-field-label data-slot="field-label">Terminal width</ui-field-label>
    <ui-segmented-control data-slot="segmented-control" aria-label="Terminal width" value="${DEFAULT_TUI_COLS}"
      style="flex-wrap: wrap;">
      <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
      ${TUI_WIDTHS.map((n) => `<ui-segmented-control-item data-slot="segmented-control-item"
        value="${n}" aria-label="${n} characters">${n}</ui-segmented-control-item>`).join('')}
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
 *   readOnly?: boolean, focusLinks?: unknown,
 *   fields?: import('../model/bound-display.js').FieldTitles }} PreviewState */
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

/**
 * Preview the active section. The host can move `controls` beside `element`.
 * @param {Document} doc
 * @param {{ onSelectBlock?: (blockId: string) => void, onWidthChange?: (cols: number) => unknown,
 *   onPaintArt?: (ids: ReadonlySet<string>) => void, readPixels?: import('./tui-figures.js').ReadPixels }} [options]
 */
export function createTuiPreviewPanel(doc, { onSelectBlock, onWidthChange, onPaintArt = () => {}, readPixels } = {}) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const hintId = `agility-tui-preview-hint-${++hintCount}`;
  const parsed = new Parser().parseFromString(panelMarkup(hintId), 'text/html');
  const element = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const widthField = /** @type {HTMLElement} */ (element.querySelector('ui-field'));
  const width = widthField.querySelector('ui-segmented-control');
  const summary = /** @type {HTMLElement} */ (element.querySelector('[data-slot="agility-tui-focus"]'));
  const actions = element.querySelector('[data-slot="agility-tui-focus-actions"]');
  const pre = element.querySelector('pre');
  const status = element.querySelector('[role="status"]');

  let cols = DEFAULT_TUI_COLS;
  let layoutIssues = 0;
  let destroyed = false;
  let selectBlock = onSelectBlock;
  /** @type {PreviewState | null} */ let state = null;
  /** @type {ReturnType<typeof project> | null} */ let preview = null;
  /** @type {Focus | null} */ let focus = null;
  /** Preserve the reader's scroll on re-sync. @type {string | null} */ let revealed = null;
  const figures = createTuiFigures(doc, () => {
    if (!destroyed && preview) render();
  }, readPixels, pre);

  /** @param {ReturnType<typeof createChromeButton>} button */
  const ownsButton = (button) => !destroyed && element.isConnected && actions.parentNode === element &&
    button.host.parentNode === actions && button.slot.parentNode === button.host;
  const previous = createChromeButton(doc, 'Previous block', () => {
    if (ownsButton(previous)) move('ArrowUp');
  }, true);
  previous.slot.title = 'Previous block (Shift+Tab or Up arrow)';
  const next = createChromeButton(doc, 'Next block', () => {
    if (ownsButton(next)) move('ArrowDown');
  }, true);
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
    figures.prepare([], cols);
    onPaintArt(figures.paint(pre, ''));
    delete pre.dataset.focusBlock;
    writeText(summary, '');
    writeText(status, message);
    revealed = null;
  }

  function updateAudit() {
    if (pre.hidden || !preview) return;
    const scroll = pre.scrollWidth > pre.clientWidth;
    const messages = [auditSummary('Keyboard order', preview.linkIssues)];
    if (layoutIssues || !scroll) messages.push(auditSummary('Terminal layout', layoutIssues));
    if (scroll) messages.push(`Scroll sideways to see all ${cols} characters.`);
    writeText(status, messages.join(' '));
  }

  const Observer = doc.defaultView?.ResizeObserver;
  const resize = Observer && new Observer(updateAudit);
  resize?.observe(pre);
  doc.fonts?.ready.then(updateAudit);
  doc.fonts?.addEventListener('loadingdone', updateAudit);

  function render() {
    const { plan, panes, blocks, byId, sectionId, linkIssues } = preview;
    const focusId = focus.blockId;
    const name = paneFocusName(byId.get(focusId));
    const index = plan.focusOrder.indexOf(focusId) + 1;
    previous.setDisabled(!plan.focusLinks[focusId].previous);
    next.setDisabled(!plan.focusLinks[focusId].next);
    summary.hidden = false;
    const position = `${index} of ${plan.focusOrder.length}`;
    // The terminal's own selection, not the page's focus: it reads as a position, the name after it.
    writeText(summary, name ? `Block ${position}: ${name}` : `Block ${position}`);
    let frame;
    try {
      const fields = state?.fields;
      frame = renderTuiFrame(panes, { cols, focusId, sectionId, fields, art: figures.prepare(panes, cols) });
      layoutIssues = validateTuiFrame(frame, cols, { blocks, focusId, fields }).length;
    } catch {
      frame = '';
    }
    pre.hidden = frame === '';
    pre.tabIndex = pre.hidden ? -1 : 0;
    onPaintArt(figures.paint(pre, frame));
    pre.dataset.focusBlock = focusId;
    if (frame) updateAudit();
    else writeText(status, `${auditSummary('Keyboard order', linkIssues)} Could not render the terminal preview.`);
    const key = `${state?.section?.id ?? ''}\n${focusId}\n${cols}`;
    if (frame && key !== revealed && reveal(frame, panes.findIndex(({ id }) => id === focusId))) revealed = key;
  }

  /**
   * Scroll just enough to reveal the focused pane. A taller pane starts at its top border.
   * Return false if layout is pending, so the next render tries again.
   * @param {string} frame @param {number} index @returns {boolean}
   */
  function reveal(frame, index) {
    const line = pre.scrollHeight / frame.split('\n').length;
    const view = pre.clientHeight;
    if (!(line > 0 && view > 0)) return false;
    if (view >= pre.scrollHeight) return true;
    const pane = readBands(frame, cols, () => {})?.[index];
    const top = pane && Math.min(pane.top * line, Math.max(pre.scrollTop, (pane.bottom + 1) * line - view));
    if (pane && top !== pre.scrollTop) pre.scrollTop = top;
    return true;
  }

  /** @param {string | null} preferredId */
  function rebuild(preferredId) {
    const section = state?.section;
    if (!section) return clear('Select a section to preview it in the terminal.');
    const blocks = Array.isArray(section.blocks) ? section.blocks.filter(hasId) : [];
    const options = { cols, frame: state.frame, readOnly: state.readOnly };
    try {
      preview = project({ ...section, type: 'section', id: section.id ?? '', blocks }, options, state.focusLinks);
    } catch {
      return clear('Could not build a terminal preview for this section.');
    }
    const { plan } = preview;
    if (!plan.focusOrder.length) return clear('This section has no blocks to preview.');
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
    // The host may have removed the block since sync, or may sync again in the callback.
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
    if (destroyed || !element.isConnected || width.parentNode !== widthField ||
      ![element, element.parentNode].includes(widthField.parentNode)) return;
    const selected = TUI_WIDTHS.find((width) => String(width) === value);
    if (selected === undefined || selected === cols) return;
    cols = selected;
    pre.setAttribute('style', frameStyle(cols));
    holdHeight(element.parentElement, () => {
      rebuild(focus?.blockId ?? null);
      return onWidthChange?.(cols);
    });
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
    figures.destroy();
    resize?.disconnect();
    doc.fonts?.removeEventListener('loadingdone', updateAudit);
    width.removeEventListener('valuechange', onWidth);
    pre.removeEventListener('keydown', onKey);
    element.remove();
    if (widthField.parentNode !== element) widthField.remove();
    clear('');
  }

  width.addEventListener('valuechange', onWidth);
  pre.addEventListener('keydown', onKey);
  sync();
  return { element, controls: widthField, sync, destroy };
}
