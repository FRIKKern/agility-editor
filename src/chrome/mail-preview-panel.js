import { auditMailContrast } from '../ops/mail-darkmode.js';
import { evaluateMailMatrix } from '../ops/mail-matrix.js';
import { blockNames, nameDash } from './block-name.js';
import { createChromeButton } from './button.js';
import { createInboxRow } from './mail-inbox-row.js';
import { createMailFrameDialog } from './mail-frame-dialog.js';
import { createMailFrame } from './mail-frame.js';
import { MAIL_PREVIEW_MARKUP } from './mail-preview-markup.js';
import {
  clientSupport, compatibilityCopy, DARK_DESCRIPTION, exportCopy, gmailSizeCopy, IMAGES_COPY, inspectSection,
  own,
} from './mail-preview-view.js';

/** @import { BindingContext } from '../ops/mail-transform.js' */
/** @typedef {{ section?: unknown, context?: BindingContext, readOnly?: boolean, darkModeSpec?: unknown,
 * gaps?: import('../model/bound-display.js').ReaderGap[] }} State */
/** @typedef {{ onSelectBlock?: (id: string) => void, listDifferences?: boolean, onExportHtml?: (result: {
 * html: string, envelope: import('./mail-inbox-row.js').Envelope, valid: boolean }) => void }} Options */
/** @typedef {import('./mail-preview-view.js').Finding} Finding */

let nextDarkDescriptionId = 0;

/**
 * `listDifferences: false` puts Web differences above the panel.
 * @param {Document} doc @param {Options} [options]
 */
export function createMailPreviewPanel(doc, { onSelectBlock, onExportHtml, listDifferences = true } = {}) {
  const parser = new (doc.defaultView?.DOMParser ?? DOMParser)();
  const page = parser.parseFromString(MAIL_PREVIEW_MARKUP, 'text/html');
  const element = doc.importNode(/** @type {HTMLElement} */ (page.body.firstElementChild), true);
  const widthControl = element.querySelector('[aria-label="Email width"]');
  const darkControl = element.querySelector('[aria-label="Dark-mode checks"]');
  const darkField = darkControl.parentNode;
  const darkDescription = doc.createElement('p');
  darkDescription.id = `agility-mail-dark-description-${++nextDarkDescriptionId}`;
  darkDescription.textContent = DARK_DESCRIPTION;
  darkControl.setAttribute('aria-describedby', darkDescription.id);
  darkField.appendChild(darkDescription);
  const status = element.querySelector('p[role="status"]');
  const part = (name) => /** @type {HTMLElement} */ (element.querySelector(`[data-slot=agility-mail-${name}]`));
  const controls = part('controls');
  const sheet = part('sheet');
  const title = sheet.querySelector('h3');
  const inbox = createInboxRow(part('snippet'), part('inbox-note'));
  const content = part('content');
  const images = part('images');
  const imagesNote = images.querySelector('p');
  // Dark-mode checks affect the frame alone (ADR 0010).
  Object.assign(content.dataset, { skin: 'neutral', colorScheme: 'light' });
  content.style.marginBlockEnd = 'calc(var(--ui-spacing, 0.25rem)*3)';
  const source = part('source');
  const code = source.querySelector('pre');
  const diagnostics = element.querySelector('section');
  const clients = part('clients');
  const budget = part('budget');
  const darkNote = part('dark-note');
  const findings = part('findings');

  let mode = 'desktop';
  let darkMode = false;
  let loadImages = false;
  let sectionId;
  let destroyed = false;
  let readOnly = false;
  /** @type {ReturnType<typeof inspectSection> | undefined} */ let preview;
  let darkModeSpec;
  let sectionFeatures;
  let blockFeatures = [];
  /** @type {Map<string, string>} */ let directNames = new Map();
  let findingsRevision = 0;

  /** @param {...Node} chain */
  function owns(...chain) {
    return !destroyed && element.isConnected &&
      chain.every((child, index) => child.parentNode === (index ? chain[index - 1] : element));
  }

  const exportButton = onExportHtml && createChromeButton(doc, 'Export email HTML', () => {
    if (owns(controls, exportButton.host, exportButton.slot) && !readOnly && preview?.html) {
      onExportHtml({ html: preview.html, envelope: preview.envelope, valid: true });
    }
  }, true);
  if (exportButton) controls.append(exportButton.host);

  const sourceButton = createChromeButton(doc, 'View HTML source', () => {
    if (owns(sheet, source, sourceButton.host, sourceButton.slot) && code.parentNode === source && preview?.html) {
      setSourceExpanded(code.hidden);
    }
  }, true);
  source.prepend(sourceButton.host);

  const mailFrame = createMailFrame(doc, content);
  const fullSize = createMailFrameDialog(mailFrame.frame, parser, () => {
    const label = element.parentElement?.getAttribute('aria-labelledby');
    const heading = doc.getElementById(label ?? '');
    if (heading) heading.focus();
    else {
      element.tabIndex = -1;
      element.focus();
      if (doc.activeElement === element) {
        element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true });
      } else element.removeAttribute('tabindex');
    }
  });
  content.before(fullSize.element);
  const imagesButton = createChromeButton(doc, 'Load images', () => {
    if (owns(sheet, images, imagesButton.host, imagesButton.slot) && !images.hidden) {
      loadImages = !loadImages;
      updateSheet();
    }
  }, true);
  images.append(imagesButton.host);

  function setSourceExpanded(expanded) {
    code.hidden = !expanded;
    sourceButton.slot.setAttribute('aria-expanded', String(expanded));
  }

  function updateSheet() {
    const current = preview?.checkpoint?.sheets[mode];
    sheet.hidden = !current;
    title.textContent = current ? `${mode === 'mobile' ? 'Mobile' : 'Desktop'} preview (${current.width} px)` : '';
    sheet.style.maxWidth = current ? `${current.width}px` : '';
    inbox.show(current && preview);
    // Show checked HTML only.
    const html = (current && preview?.html) || '';
    images.hidden = !html.includes('<img ');
    imagesButton.setDisabled(images.hidden);
    imagesButton.slot.setAttribute('aria-pressed', String(loadImages));
    imagesNote.textContent = loadImages ? IMAGES_COPY.loaded : IMAGES_COPY.blocked;
    const label = `${title.textContent.replace(' preview', ' email')}${darkMode ? ', dark' : ''}`;
    mailFrame.show(html, { width: current?.width ?? 0, label, dark: darkMode, images: loadImages });
    fullSize.sync();
  }

  /** @param {Finding} finding */
  function findingItem({ message, blockId, details }) {
    const item = doc.createElement('li');
    const label = doc.createElement('span');
    const name = blockId && directNames.get(blockId);
    label.textContent = name ? nameDash(name, message) : message;
    item.append(label);
    if (onSelectBlock && name) {
      const revision = findingsRevision;
      const select = createChromeButton(doc, 'Select block', () => {
        if (revision === findingsRevision && owns(diagnostics, findings, item, select.host, select.slot)) {
          onSelectBlock(blockId);
        }
      });
      const action = `Select ${name} — ${message}`;
      select.host.setAttribute('aria-label', action);
      select.slot.setAttribute('aria-label', action);
      select.slot.title = `Select ${name} on the canvas`;
      select.setDisabled(false);
      item.append(select.host);
    }
    if (details) {
      const more = item.appendChild(doc.createElement('details'));
      const row = more.appendChild(doc.createElement('summary'));
      row.dataset.slot = 'agility-details';
      row.textContent = 'Details';
      more.append(details);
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
    const matrix = evaluateMailMatrix({ html: html && preview.sent, features, blocks: blockFeatures });
    const blockers = matrix.blockers.filter(({ code }) => html || code !== 'mail-html');
    const warnings = matrix.warnings.filter(({ code }) => darkMode || code !== 'apple-mail-dark-tokens');
    clients.replaceChildren(...matrix.clients.map(({ client }) => {
      const item = doc.createElement('li');
      item.textContent = clientSupport(client, blockers, warnings, Boolean(html));
      return item;
    }));
    budget.textContent = gmailSizeCopy(matrix.gmail);
    const contrast = darkMode && darkModeSpec != null ? auditMailContrast(darkModeSpec).findings : [];
    const compatibility = compatibilityCopy([...blockers, ...warnings].filter(({ code }) => code !== 'gmail-clip'));
    const review = [...(listDifferences ? preview.findings : []), ...compatibility, ...contrast];
    const none = listDifferences || !preview.findings.length ? 'No issues found.' : '';
    findings.replaceChildren(...(review.length ? review : none ? [{ message: none }] : []).map(findingItem));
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
    darkDescription.hidden = !darkMode;
    updateSheet();
    updateDiagnostics();
  }

  widthControl.addEventListener('valuechange', changeWidth);
  darkControl.addEventListener('valuechange', changeDarkMode);

  /** @param {State | null} [state] */
  function sync(state) {
    if (destroyed) return;
    const section = state?.section;
    const active = own(section, 'type') === 'section';
    const nextId = active ? own(section, 'id') : undefined;
    if (sectionId !== nextId) loadImages = false;
    sectionId = nextId;
    widthControl.toggleAttribute('disabled', !active);
    darkControl.toggleAttribute('disabled', !active);
    const blocks = active && own(section, 'blocks');
    const direct = Array.isArray(blocks) ? Array.from({ length: blocks.length }, (_, i) => own(blocks, i)) : [];
    const context = state?.context ?? undefined;
    const gaps = state?.gaps ?? [];
    directNames = blockNames([...direct, ...gaps.map(({ block }) => block)], (block) => own(block, 'id'),
      context?.doc, context?.schema?.fields, gaps);
    blockFeatures = direct.flatMap((block) => {
      const id = own(block, 'id');
      const features = own(block, 'features');
      return directNames.has(id) && features !== undefined ? [{ id, features }] : [];
    });
    const features = own(section, 'features');
    sectionFeatures = Array.isArray(features) ? Array.from({ length: features.length }, (_, i) => own(features, i))
      : features === undefined ? [] : features;
    readOnly = state?.readOnly === true;
    darkModeSpec = state?.darkModeSpec;
    preview = active ? inspectSection(section, context, direct, gaps) : undefined;
    const html = preview?.html ?? '';
    setSourceExpanded(Boolean(html) && !code.hidden && code.textContent === html);
    source.hidden = !html;
    sourceButton.setDisabled(!html);
    code.textContent = html;
    const [message, tooltip] = exportCopy(active, html, readOnly, Boolean(exportButton), listDifferences);
    const summary = preview?.omittedAll ? 'No blocks to show in email.' : message;
    if (status.textContent !== summary) status.textContent = summary;
    if (exportButton) {
      exportButton.slot.title = preview?.omittedAll ? summary : tooltip;
      exportButton.setDisabled(readOnly || !html);
    }
    updateSheet();
    updateDiagnostics();
  }

  function destroy() {
    if (destroyed) return;
    sync();
    destroyed = true;
    mailFrame.destroy();
    widthControl.removeEventListener('valuechange', changeWidth);
    darkControl.removeEventListener('valuechange', changeDarkMode);
    element.remove();
  }

  darkDescription.hidden = true;
  sync();
  return { element, after: sheet, sync, destroy };
}
