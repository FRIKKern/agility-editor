import { extractLinkGraph, validateLinkGraph } from '../core/link-graph.js';
import { auditMailContrast } from '../ops/mail-darkmode.js';
import { evaluateMailMatrix } from '../ops/mail-matrix.js';
import { createChromeButton } from './button.js';
import {
  clientLabel, compatibilityCopy, exportCopy, gmailSizeCopy, inspectSection, MAIL_PREVIEW_MARKUP, own, previewContent,
} from './mail-preview-view.js';

/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {{ section?: unknown, context?: BindingContext, readOnly?: boolean, darkModeSpec?: unknown }} State */
/** @typedef {{ onSelectBlock?: (id: string) => void,
 * onExportHtml?: (result: { html: string, valid: boolean }) => void }} Options */
/** @typedef {import('./mail-preview-view.js').Finding} Finding */

/** @param {Document} doc @param {Options} [options] */
export function createMailPreviewPanel(doc, { onSelectBlock, onExportHtml } = {}) {
  const parser = new (doc.defaultView?.DOMParser ?? DOMParser)();
  const page = parser.parseFromString(MAIL_PREVIEW_MARKUP, 'text/html');
  const element = doc.importNode(/** @type {HTMLElement} */ (page.body.firstElementChild), true);
  const widthControl = element.querySelector('[aria-label="Preview width"]');
  const darkControl = element.querySelector('[aria-label="Dark-mode checks"]');
  const darkField = darkControl.parentNode;
  const status = element.querySelector('p[role="status"]');
  const part = (name) => /** @type {HTMLElement} */ (element.querySelector(`[data-slot=agility-mail-${name}]`));
  const controls = part('controls');
  const sheet = part('sheet');
  const title = sheet.querySelector('h3');
  const snippet = part('snippet');
  const content = part('content');
  const source = part('source');
  const code = source.querySelector('pre');
  const diagnostics = element.querySelector('section');
  const clients = part('clients');
  const budget = part('budget');
  const darkNote = part('dark-note');
  const findings = part('findings');

  let mode = 'desktop';
  let darkMode = false;
  let destroyed = false;
  let readOnly = false;
  let anchorConflict = false;
  /** @type {ReturnType<typeof inspectSection> | undefined} */ let preview;
  let darkModeSpec;
  let sectionFeatures;
  let blockFeatures = [];
  let directIds = new Set();
  let findingsRevision = 0;

  /** @param {...Node} chain */
  function owns(...chain) {
    return !destroyed && element.isConnected &&
      chain.every((child, index) => child.parentNode === (index ? chain[index - 1] : element));
  }

  const exportButton = onExportHtml && createChromeButton(doc, 'Export email HTML', () => {
    if (owns(controls, exportButton.host, exportButton.slot) && !readOnly && (preview?.html || anchorConflict)) {
      onExportHtml({ html: anchorConflict ? '' : preview.html, valid: !anchorConflict });
    }
  });
  if (exportButton) controls.append(exportButton.host);

  const sourceButton = createChromeButton(doc, 'View HTML source', () => {
    if (owns(sheet, source, sourceButton.host, sourceButton.slot) && code.parentNode === source && preview?.html) {
      setSourceExpanded(code.hidden);
    }
  });
  source.prepend(sourceButton.host);

  function setSourceExpanded(expanded) {
    code.hidden = !expanded;
    sourceButton.slot.setAttribute('aria-expanded', String(expanded));
  }

  function updateSheet() {
    const current = preview?.checkpoint?.sheets[mode];
    sheet.hidden = !current;
    title.textContent = current ? `${mode === 'mobile' ? 'Mobile' : 'Desktop'} preview (${current.width} px)` : '';
    sheet.style.maxWidth = current ? `${current.width}px` : '';
    const text = current?.snippet.text;
    snippet.textContent = text ? `Inbox preview: ${text}` : 'No inbox preview text.';
  }

  /** @param {Finding} finding */
  function findingItem({ message, blockId }) {
    const item = doc.createElement('li');
    const label = doc.createElement('span');
    label.textContent = blockId ? `Block ${blockId}: ${message}` : message;
    item.append(label);
    if (onSelectBlock && directIds.has(blockId)) {
      const revision = findingsRevision;
      const select = createChromeButton(doc, 'Select block', () => {
        if (revision === findingsRevision && owns(diagnostics, findings, item, select.host, select.slot)) {
          onSelectBlock(blockId);
        }
      });
      const name = `Select block ${blockId}: ${message}`;
      select.host.setAttribute('aria-label', name);
      select.slot.setAttribute('aria-label', name);
      select.slot.title = `Select block ${blockId} on the canvas`;
      select.setDisabled(false);
      item.append(select.host);
    }
    return item;
  }

  function updateDiagnostics() {
    findingsRevision++;
    diagnostics.hidden = !preview;
    darkNote.hidden = !preview || !darkMode || darkModeSpec != null;
    if (!preview) {
      clients.replaceChildren();
      findings.replaceChildren();
      budget.textContent = '';
      return;
    }
    const html = preview.html || undefined;
    const features = darkMode && Array.isArray(sectionFeatures)
      ? [...sectionFeatures, 'dark-mode-token-switching'] : sectionFeatures;
    const matrix = evaluateMailMatrix({ html, features, blocks: blockFeatures });
    const blockers = matrix.blockers.filter(({ code }) => html || code !== 'mail-html');
    const warnings = matrix.warnings.filter(({ code }) => darkMode || code !== 'apple-mail-dark-tokens');
    clients.replaceChildren(...matrix.clients.map(({ client }) => {
      const applies = (finding) => finding.client === client || finding.client === 'all';
      const support = blockers.some(applies) ? 'Needs review' : warnings.some(applies) ? 'Limited support'
        : html ? 'No issues' : 'Not checked yet';
      const item = doc.createElement('li');
      item.textContent = clientLabel(client, support);
      return item;
    }));
    budget.textContent = gmailSizeCopy(matrix.gmail);
    const contrast = darkMode && darkModeSpec != null ? auditMailContrast(darkModeSpec).findings : [];
    const compatibility = [...blockers, ...warnings].filter(({ code }) => code !== 'gmail-clip').map(compatibilityCopy);
    const review = [...preview.findings, ...compatibility, ...contrast];
    findings.replaceChildren(...(review.length ? review : [{ message: 'No issues found.' }]).map(findingItem));
  }

  /** @param {Event} event */
  function changeWidth(event) {
    if (!owns(widthControl) || widthControl.hasAttribute('disabled')) return;
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (value !== 'desktop' && value !== 'mobile') return;
    mode = value;
    updateSheet();
  }

  /** @param {Event} event */
  function changeDarkMode(event) {
    if (!owns(darkField, darkControl) || darkControl.hasAttribute('disabled')) return;
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (value !== 'on' && value !== 'off') return;
    darkMode = value === 'on';
    updateDiagnostics();
  }

  widthControl.addEventListener('valuechange', changeWidth);
  darkControl.addEventListener('valuechange', changeDarkMode);

  /** @param {State | null} [state] */
  function sync(state) {
    if (destroyed) return;
    const section = state?.section;
    const active = own(section, 'type') === 'section';
    widthControl.toggleAttribute('disabled', !active);
    darkControl.toggleAttribute('disabled', !active);
    const blocks = active && own(section, 'blocks');
    const direct = Array.isArray(blocks) ? Array.from({ length: blocks.length }, (_, i) => own(blocks, i)) : [];
    const seen = new Set();
    directIds = new Set();
    for (const block of direct) {
      const id = own(block, 'id');
      if (typeof id !== 'string' || !id.trim()) continue;
      if (seen.has(id)) directIds.delete(id);
      else directIds.add(id);
      seen.add(id);
    }
    blockFeatures = direct.flatMap((block) => {
      const id = own(block, 'id');
      const features = own(block, 'features');
      return directIds.has(id) && features !== undefined ? [{ id, features }] : [];
    });
    const features = own(section, 'features');
    sectionFeatures = Array.isArray(features) ? Array.from({ length: features.length }, (_, i) => own(features, i))
      : features === undefined ? [] : features;
    readOnly = state?.readOnly === true;
    darkModeSpec = state?.darkModeSpec;
    const context = state?.context ?? undefined;
    preview = active ? inspectSection(section, context, direct) : undefined;
    // The renderer withholds conflicting HTML. Export still reports the failed attempt.
    anchorConflict = Boolean(preview?.checkpoint && validateLinkGraph(extractLinkGraph(section, context))
      .some(({ code }) => code === 'duplicate-anchor' || code === 'ambiguous-anchor'));
    const html = preview?.html ?? '';
    setSourceExpanded(Boolean(html) && !code.hidden && code.textContent === html);
    source.hidden = !html;
    sourceButton.setDisabled(!html);
    code.textContent = html;
    content.replaceChildren(...previewContent(doc, parser, html));
    const [message, tooltip] = exportCopy(active, anchorConflict ? '' : html, readOnly);
    if (status.textContent !== message) status.textContent = message;
    if (exportButton) {
      exportButton.slot.title = tooltip;
      exportButton.setDisabled(readOnly || (!html && !anchorConflict));
    }
    updateSheet();
    updateDiagnostics();
  }

  function destroy() {
    if (destroyed) return;
    sync();
    destroyed = true;
    widthControl.removeEventListener('valuechange', changeWidth);
    darkControl.removeEventListener('valuechange', changeDarkMode);
    element.remove();
  }

  sync();
  return { element, sync, destroy };
}
