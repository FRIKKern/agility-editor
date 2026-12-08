import { extractLinkGraph, validateLinkGraph } from '../core/link-graph.js';
import { planMailPreview } from '../core/mail-preview.js';
import { auditMailContrast } from '../ops/mail-darkmode.js';
import { evaluateMailMatrix } from '../ops/mail-matrix.js';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../ops/mail-transform.js').BindingContext} BindingContext */
/** @typedef {{ section?: unknown, context?: BindingContext, readOnly?: boolean, darkModeSpec?: unknown }} State */
/** @typedef {{ onSelectBlock?: (id: string) => void,
 * onExportHtml?: (result: { html: string, valid: boolean }) => void }} Options */
/** @typedef {{ message: string, blockId?: string }} Finding */

const CLIENT_NAMES = {
  'apple-mail': 'Apple Mail', 'gmail-web': 'Gmail web', 'gmail-mobile': 'Gmail mobile',
  'outlook-desktop': 'Outlook desktop', fastmail: 'Fastmail',
};

const MARKUP = `
<section data-slot="agility-mail-preview-panel" aria-label="Email preview and diagnostics">
  <ui-segmented-control data-slot="segmented-control" aria-label="Email preview width" value="desktop">
    <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
    <ui-segmented-control-item data-slot="segmented-control-item" value="desktop">Desktop</ui-segmented-control-item>
    <ui-segmented-control-item data-slot="segmented-control-item" value="mobile">Mobile</ui-segmented-control-item>
  </ui-segmented-control>
  <ui-segmented-control data-slot="segmented-control" aria-label="Dark-mode check" value="off">
    <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
    <ui-segmented-control-item data-slot="segmented-control-item" value="off">Off</ui-segmented-control-item>
    <ui-segmented-control-item data-slot="segmented-control-item" value="on">On</ui-segmented-control-item>
  </ui-segmented-control>
  <p role="status" aria-live="polite"></p>
  <div data-slot="agility-mail-sheet" hidden>
    <h3></h3>
    <p aria-label="Inbox snippet"></p>
    <div data-slot="agility-mail-content" aria-label="Email content preview"></div>
    <details>
      <summary>Email HTML source</summary>
      <pre style="white-space: pre-wrap; overflow-wrap: anywhere;"></pre>
    </details>
  </div>
  <section aria-label="Email diagnostics" hidden>
    <h3>Client support</h3>
    <ul data-slot="agility-mail-clients"></ul>
    <p data-slot="agility-mail-budget"></p>
    <ul data-slot="agility-mail-findings" aria-label="Email findings"></ul>
  </section>
</section>`;

function own(value, key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

function blockAt(path, blocks) {
  const match = /^(?:section\.)?blocks\[(\d+)\]$/.exec(path);
  return match ? blocks[Number(match[1])] : undefined;
}

function inspectSection(section, context, blocks) {
  let checkpoint;
  /** @type {Finding[]} */ const findings = [];
  let html = '';
  try {
    ({ checkpoint } = planMailPreview(section, context));
    const { mail, preheader } = checkpoint;
    for (const { reason } of mail.ledger.losses) findings.push({ message: reason });
    if (preheader.hiddenPadding) findings.push({ message: 'The authored preheader ends with hidden padding.' });
    const nodes = mail.chunks.flatMap(({ nodes }) => nodes);
    for (const { id, intent } of nodes) {
      if (intent.fallbackKind) findings.push({ blockId: id, message: `Email fallback: ${intent.fallbackKind}.` });
    }
    const rendered = renderMailHtml(nodes, { expectedSpec: mail.ledger });
    const validation = validateMailHtml(rendered, mail.ledger);
    if (validation.ok) html = rendered;
    else findings.push(...validation.findings);
  } catch (error) {
    const finding = error?.finding;
    const message = finding?.message ?? (error instanceof Error ? error.message : 'Email rendering failed.');
    const blockId = own(blockAt(finding?.path ?? '', blocks), 'id');
    findings.push({ message, blockId });
  }
  let graph;
  try { graph = extractLinkGraph(section, context); }
  catch { graph = extractLinkGraph(section); }
  const owners = new Map([...graph.links, ...graph.anchors].map(({ path, owner }) => [path, owner]));
  for (const { message, path } of validateLinkGraph(graph)) {
    findings.push({ message, blockId: own(blockAt(owners.get(path) ?? '', blocks), 'id') });
  }
  return { checkpoint, html, findings };
}

// Read the validated table in an inert template and mount only text.
function previewContent(doc, parser, html) {
  if (!html) return [];
  const page = parser.parseFromString(`<template>${html}</template>`, 'text/html');
  const template = page.querySelector('template');
  return [...template.content.querySelectorAll('td > :not(span)')].map((part) => {
    const tag = part.localName;
    const node = doc.createElement(/^h[1-6]$/.test(tag) ? tag : 'p');
    node.textContent = tag === 'img' ? part.getAttribute('alt') ?? '' : part.textContent;
    return node;
  });
}

/** @param {Document} doc @param {Options} [options] */
export function createMailPreviewPanel(doc, { onSelectBlock, onExportHtml } = {}) {
  const parser = new (doc.defaultView?.DOMParser ?? DOMParser)();
  const page = parser.parseFromString(MARKUP, 'text/html');
  const element = doc.importNode(/** @type {HTMLElement} */ (page.body.firstElementChild), true);
  const widthControl = element.querySelector('[aria-label="Email preview width"]');
  const darkControl = element.querySelector('[aria-label="Dark-mode check"]');
  const status = element.querySelector('p[role="status"]');
  const part = (name) => /** @type {HTMLElement} */ (element.querySelector(`[data-slot=agility-mail-${name}]`));
  const sheet = part('sheet');
  const title = sheet.querySelector('h3');
  const snippet = sheet.querySelector('p');
  const content = part('content');
  const source = sheet.querySelector('details');
  const code = source.querySelector('pre');
  const diagnostics = element.querySelector('section');
  const clients = part('clients');
  const budget = part('budget');
  const findings = part('findings');

  let mode = 'desktop';
  let darkMode = false;
  let destroyed = false;
  let readOnly = false;
  /** @type {ReturnType<typeof inspectSection> | undefined} */ let preview;
  let darkModeSpec;
  let sectionFeatures;
  let blockFeatures = [];
  let directIds = new Set();

  const exportButton = onExportHtml && createChromeButton(doc, 'Export email HTML', () => {
    if (!destroyed && !readOnly && preview?.html) onExportHtml({ html: preview.html, valid: true });
  });
  if (exportButton) element.append(exportButton.host);

  function updateSheet() {
    const current = preview?.checkpoint?.sheets[mode];
    sheet.hidden = !current;
    title.textContent = current ? `${mode === 'mobile' ? 'Mobile' : 'Desktop'} email (${current.width} px)` : '';
    sheet.style.maxWidth = current ? `${current.width}px` : '';
    snippet.textContent = current ? current.snippet.text || 'No inbox snippet.' : '';
  }

  /** @param {Finding} finding */
  function findingItem({ message, blockId }) {
    const item = doc.createElement('li');
    const direct = directIds.has(blockId);
    const label = direct ? `${blockId}: ${message}` : message;
    if (onSelectBlock && direct) {
      const select = createChromeButton(doc, label, () => {
        if (findings.contains(item) && directIds.has(blockId)) onSelectBlock(blockId);
      });
      select.setDisabled(false);
      item.append(select.host);
    } else item.textContent = label;
    return item;
  }

  function updateDiagnostics() {
    diagnostics.hidden = !preview;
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
        : html ? 'No findings' : 'Unchecked';
      const item = doc.createElement('li');
      item.textContent = `${CLIENT_NAMES[client]}: ${support}`;
      return item;
    }));
    const size = matrix.gmail;
    budget.textContent = size ? `${size.bytes} / ${size.limitBytes} Gmail budget bytes · `
      + (size.clipped ? 'Over budget' : 'Within budget') : 'Gmail budget unavailable.';
    const contrast = darkMode && darkModeSpec != null ? auditMailContrast(darkModeSpec).findings : [];
    const compatibility = [...blockers, ...warnings].filter(({ code }) => code !== 'gmail-clip')
      .map(({ blockId, client, code, feature, message, recommendation }) => {
        const detail = feature ? `${code.slice('mail-feature-'.length)} support for ${feature}.` : message;
        const prefix = client === 'all' ? '' : `${CLIENT_NAMES[client]}: `;
        return { blockId, message: prefix + detail + (recommendation ? ` ${recommendation}` : '') };
      });
    findings.replaceChildren(...[...preview.findings, ...compatibility, ...contrast].map(findingItem));
  }

  /** @param {Event} event */
  function changeWidth(event) {
    const value = /** @type {CustomEvent} */ (event).detail?.value;
    if (value !== 'desktop' && value !== 'mobile') return;
    mode = value;
    updateSheet();
  }

  /** @param {Event} event */
  function changeDarkMode(event) {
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
    preview = active ? inspectSection(section, state?.context ?? undefined, direct) : undefined;
    const html = preview?.html ?? '';
    source.hidden = !html;
    code.textContent = html;
    content.replaceChildren(...previewContent(doc, parser, html));
    const message = html ? 'Email HTML passes validation.' : active ? 'Email HTML unavailable.'
      : 'Select a section to preview email.';
    if (status.textContent !== message) status.textContent = message;
    exportButton?.setDisabled(readOnly || !html);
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
