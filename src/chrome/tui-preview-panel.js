import { auditTuiFocus, moveTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { createChromeButton } from './button.js';

const MARKUP = `
<section data-slot="agility-tui-preview-panel" aria-label="Terminal surface preview">
  <ui-segmented-control data-slot="segmented-control" aria-label="Terminal columns" value="80">
    <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
    <ui-segmented-control-item data-slot="segmented-control-item" value="80">80 columns</ui-segmented-control-item>
    <ui-segmented-control-item data-slot="segmented-control-item" value="100">100 columns</ui-segmented-control-item>
    <ui-segmented-control-item data-slot="segmented-control-item" value="120">120 columns</ui-segmented-control-item>
  </ui-segmented-control>
  <p data-slot="agility-tui-focus" aria-live="polite"></p>
  <div data-slot="agility-tui-focus-actions" role="group" aria-label="Focus navigation"></div>
  <pre data-slot="agility-tui-frame" tabindex="-1" aria-label="Terminal focus preview"></pre>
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
  if (!count) return `${subject} passed.`;
  return `${subject} needs review (${count} ${count === 1 ? 'issue' : 'issues'}).`;
}

/** @param {WebSection} section @param {Parameters<typeof planTuiFlow>[1]} options @param {unknown} links */
function project(section, options, links) {
  const plan = planTuiFlow(section, options);
  const { nodes } = transformWebToTui(section, options);
  const panes = nodes.map((node) => {
    const copy = node.block.text ?? node.block.content;
    return node.title === node.id && typeof copy === 'string' && copy.trim() ? { ...node, title: copy } : node;
  });
  const byId = new Map(panes.map((pane) => [pane.id, pane]));
  const blocks = plan.readingOrder.map((id) => {
    const { fieldKey, fallback } = byId.get(id);
    return { id, fieldKey, figure: fallback?.kind === 'media' };
  });
  return { plan, panes, blocks, byId, linkIssues: auditTuiFocus(plan, links).length };
}

/**
 * Preview the direct blocks of the host's active section. Sync can supply a selected block and custom links to audit.
 * @param {Document} doc
 * @param {{ onSelectBlock?: (blockId: string) => void }} [options]
 */
export function createTuiPreviewPanel(doc, { onSelectBlock } = {}) {
  const Parser = doc.defaultView?.DOMParser ?? DOMParser;
  const parsed = new Parser().parseFromString(MARKUP, 'text/html');
  const element = /** @type {HTMLElement} */ (doc.importNode(parsed.body.firstElementChild, true));
  const width = element.querySelector('ui-segmented-control');
  const summary = element.querySelector('[data-slot="agility-tui-focus"]');
  const pre = element.querySelector('pre');
  const status = element.querySelector('[role="status"]');

  let cols = 80;
  let destroyed = false;
  let selectBlock = onSelectBlock;
  /** @type {PreviewState | null} */ let state = null;
  /** @type {ReturnType<typeof project> | null} */ let preview = null;
  /** @type {Focus | null} */ let focus = null;

  const previous = createChromeButton(doc, 'Previous focus', () => {
    if (element.contains(previous.slot)) move('ArrowUp');
  });
  const next = createChromeButton(doc, 'Next focus', () => {
    if (element.contains(next.slot)) move('ArrowDown');
  });
  element.querySelector('[data-slot="agility-tui-focus-actions"]').append(previous.host, next.host);

  /** @param {boolean} enabled */
  function setNavigation(enabled) {
    previous.setDisabled(!enabled);
    next.setDisabled(!enabled);
    pre.tabIndex = enabled ? 0 : -1;
  }

  /** @param {string} message */
  function clear(message) {
    preview = null;
    focus = null;
    setNavigation(false);
    writeText(pre, '');
    writeText(summary, 'No block in focus.');
    writeText(status, message);
  }

  function render() {
    const { plan, panes, blocks, byId, linkIssues } = preview;
    const focusId = focus.blockId;
    const { title } = byId.get(focusId);
    const index = plan.focusOrder.indexOf(focusId) + 1;
    writeText(summary, `Focused block ${index} of ${plan.focusOrder.length} · ${title}`);
    const links = linkIssues ? auditSummary('The focus flow', linkIssues) : 'Focus links passed.';
    let frame = '';
    let audit;
    try {
      frame = renderTuiFrame(panes, { cols, focusId });
      audit = auditSummary('The terminal frame', validateTuiFrame(frame, cols, { blocks, focusId }).length);
    } catch {
      audit = 'The terminal frame could not be drawn.';
    }
    writeText(pre, frame);
    writeText(status, `${links} ${audit}`);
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
      return clear('This section could not be previewed.');
    }
    const { plan } = preview;
    const from = preferredId !== null && preview.byId.has(preferredId) ? plan.focusLinks[preferredId].previous : null;
    focus = moveTuiFocus(plan, 'Tab', { blockId: from, scrollTop: focus?.scrollTop });
    setNavigation(true);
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
    if (!element.contains(pre) || event.defaultPrevented || event.isComposing) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (key === 'Tab') move(event.shiftKey ? 'Shift+Tab' : key, event);
    else if (key === 'ArrowDown' || key === 'ArrowUp') move(key, event);
  }

  /** @param {Event} event */
  function onWidth(event) {
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (destroyed || !element.isConnected || !element.contains(width)) return;
    if (value !== '80' && value !== '100' && value !== '120') return;
    if (Number(value) === cols) return;
    cols = Number(value);
    rebuild(focus?.blockId ?? null);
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
    clear('');
    element.remove();
  }

  width.addEventListener('valuechange', onWidth);
  pre.addEventListener('keydown', onKey);
  sync();
  return { element, sync, destroy };
}
