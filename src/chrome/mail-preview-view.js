import { canvasLabel } from '../canvas/canvas-label.js';
import { planMailPreview } from '../core/mail-preview.js';
import { displayBlock } from '../model/bound-display.js';
import { formSummaryNote } from '../ops/mail-form.js';
import { BLOCK_MARGIN, CALLOUT_STYLE, DESCRIPTION_STYLE } from '../ops/mail-markup.js';
import { renderMailHtml } from '../ops/mail-render.js';

/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {{ message: string, blockId?: string }} Finding */
/** @typedef {ReturnType<typeof import('../ops/mail-matrix.js').evaluateMailMatrix>} Matrix */

const CLIENT_NAMES = {
  'apple-mail': 'Apple Mail', 'gmail-web': 'Gmail web', 'gmail-mobile': 'Gmail mobile',
  'outlook-desktop': 'Outlook desktop', fastmail: 'Fastmail',
};

const FEATURE_NAMES = {
  'custom-fonts': 'custom fonts', 'responsive-media-queries': 'responsive layouts',
  'mso-vml': 'Outlook vector graphics', 'mso-conditional-wrappers': 'Outlook layout wrappers',
  'rounded-borders': 'rounded corners', 'dark-mode-token-switching': 'automatic dark-mode colors',
  'background-images': 'background images', 'interactive-widgets': 'interactive controls',
};

const SUPPORT = {
  'mail-feature-unsupported': 'Does not support', 'mail-feature-degraded': 'Partially supports',
  'mail-feature-fallback': 'Uses a fallback for',
};

const EXPORT_COPY = {
  empty: ['Select a section to preview it as an email.', 'Select a section to export email HTML'],
  blocked: ['Email preview unavailable. Fix the issues below to export.',
    'Fix the issues below before exporting email HTML'],
  readOnly: ['Email preview ready. Export is disabled in read-only mode.', 'Export is disabled in read-only mode'],
  ready: ['Email preview ready to export.', 'Export email HTML'],
};

// A panel with no export hook only previews, so its copy never points to an export it does not have.
const PREVIEW_COPY = {
  empty: EXPORT_COPY.empty,
  blocked: ['Email preview unavailable. Fix the issues below.', ''],
  readOnly: ['Email preview ready.', ''],
  ready: ['Email preview ready.', ''],
};

// What a reader sees instead, named for the Differences from Web list (ADR 0008 Stage 1).
const FALLBACK_COPY = {
  'image-description': 'Image shown as its description.',
  'page-top-link': 'Link to the top of the page shown as text.',
};

const ANCHOR_CONFLICT_CODES = new Set(['duplicate-anchor', 'ambiguous-anchor']);

export const MAIL_PREVIEW_MARKUP = `
<section data-slot="agility-mail-preview-panel" aria-label="Email preview">
  <ui-segmented-control data-slot="segmented-control" aria-label="Preview width" value="desktop">
    <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
    <ui-segmented-control-item data-slot="segmented-control-item" value="desktop">Desktop</ui-segmented-control-item>
    <ui-segmented-control-item data-slot="segmented-control-item" value="mobile">Mobile</ui-segmented-control-item>
  </ui-segmented-control>
  <ui-field data-slot="field" title="Check dark-mode client support and color contrast"
    style="margin-block: calc(var(--ui-spacing, 0.25rem)*3);">
    <ui-field-label data-slot="field-label">Dark-mode checks</ui-field-label>
    <ui-segmented-control data-slot="segmented-control" aria-label="Dark-mode checks" value="off">
      <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
      <ui-segmented-control-item data-slot="segmented-control-item" value="off">Off</ui-segmented-control-item>
      <ui-segmented-control-item data-slot="segmented-control-item" value="on">On</ui-segmented-control-item>
    </ui-segmented-control>
  </ui-field>
  <p role="status" aria-live="polite"></p>
  <div data-slot="agility-mail-controls"></div>
  <div data-slot="agility-mail-sheet" hidden>
    <h3></h3>
    <p data-slot="agility-mail-snippet"></p>
    <div data-slot="agility-mail-content" role="region" aria-label="Email content preview"></div>
    <div data-slot="agility-mail-source" hidden>
      <pre hidden style="white-space: pre-wrap; overflow-wrap: anywhere;"></pre>
    </div>
  </div>
  <section aria-label="Email checks" hidden>
    <h3>Client support</h3>
    <ul data-slot="agility-mail-clients"></ul>
    <p data-slot="agility-mail-budget"></p>
    <p data-slot="agility-mail-dark-note" hidden>Dark-mode color contrast could not be checked for this preview.</p>
    <ul data-slot="agility-mail-findings" aria-label="Email checks to review"></ul>
  </section>
</section>`;

export function own(value, key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

/** A block's name in a difference row: its canvas label, else its type (`rich-text` reads 'Rich text'), never its
 * id. Undefined when no block has the id.
 * @param {unknown[]} blocks @param {string | undefined} blockId @param {DocValues} [doc]
 */
export function blockName(blocks, blockId, doc) {
  const block = blockId ? blocks.find((item) => own(item, 'id') === blockId) : undefined;
  if (!block) return;
  const label = canvasLabel(displayBlock(/** @type {any} */ (block), doc)).replace(/\s+/g, ' ');
  const type = own(block, 'type');
  // Paragraph words name a paragraph; a long name is cut at a word, near where the diff panel cuts it.
  const chars = [...label];
  if (label !== blockId) return chars.length > 48 ? `${chars.slice(0, 47).join('').replace(/\s+\S*$/, '')}…` : label;
  const words = typeof type === 'string' && type.trim() ? type.trim().replace(/-/g, ' ') : 'block';
  return words[0].toUpperCase() + words.slice(1);
}

/** @param {unknown[]} blocks @param {string | undefined} blockId @param {string} message @param {DocValues} [doc] */
export function rowText(blocks, blockId, message, doc) {
  const name = blockName(blocks, blockId, doc);
  return name ? `${name}: ${message}` : message;
}

function blockAt(path, blocks) {
  const match = /^(?:section\.)?blocks\[(\d+)\]$/.exec(path);
  return match ? blocks[Number(match[1])] : undefined;
}

export function inspectSection(section, context, blocks) {
  let checkpoint;
  /** @type {Finding[]} */ const findings = [];
  /** @type {MailNode[]} */ let nodes = [];
  let html = '';
  let anchorConflict = false;
  /** @type {import('../ops/mail-render.js').MailFallback[]} */ const fallbacks = [];
  const noteFallbacks = () => {
    for (const { blockId, kind } of fallbacks.splice(0)) findings.push({ blockId, message: FALLBACK_COPY[kind] });
  };
  try {
    ({ checkpoint } = planMailPreview(section, context));
    const { mail, preheader } = checkpoint;
    for (const { reason, blockId } of mail.ledger.losses) findings.push({ message: reason, blockId });
    if (preheader.hiddenPadding) findings.push({ message: 'Inbox preview text ends with hidden spacer characters.' });
    nodes = mail.chunks.flatMap(({ nodes }) => nodes);
    for (const { id, intent, sourceType, content } of nodes) {
      if (sourceType === 'form') findings.push({ blockId: id, message: formSummaryNote(content) });
      if (intent.fallbackKind) {
        findings.push({ blockId: id, message: `Uses ${intent.fallbackKind.replace(/-/g, ' ')} as an email fallback.` });
      }
    }
    html = renderMailHtml(nodes, { expectedSpec: mail.ledger, sectionId: mail.id, fallbacks });
    noteFallbacks();
  } catch (error) {
    noteFallbacks();
    if (Array.isArray(error?.findings)) {
      for (const { code, path, message } of error.findings) {
        const row = /^rows\[(\d+)\]$/.exec(path);
        findings.push({ message, blockId: row ? nodes[Number(row[1])]?.id : undefined });
        if (!error.finding && ANCHOR_CONFLICT_CODES.has(code)) anchorConflict = true;
      }
      const order = new Map(blocks.map((block, index) => [own(block, 'id'), index]));
      /** @param {Finding} finding */
      const rank = ({ blockId }) => blockId === undefined ? -1 : order.get(blockId) ?? blocks.length;
      findings.sort((a, b) => rank(a) - rank(b));
    } else {
      const finding = error?.finding;
      const message = finding?.message ??
        (error instanceof Error ? error.message : 'Could not build the email preview.');
      const blockId = own(blockAt(finding?.path ?? '', blocks), 'id');
      findings.push({ message, blockId });
    }
  }
  return { checkpoint, html, findings, anchorConflict };
}

// Read the validated table in an inert template and mount only text: a bold line stays bold, and a callout's cell
// is drawn from the renderer's own style, never copied from the markup.
export function previewContent(doc, parser, html) {
  if (!html) return [];
  const page = parser.parseFromString(`<template>${html}</template>`, 'text/html');
  const template = page.querySelector('template');
  return [...template.content.querySelectorAll('td')].flatMap((cell) => {
    const callout = cell.getAttribute('data-block-type') === 'callout';
    const parts = [...cell.querySelectorAll(':scope > :not(span)')].map((part) => {
      const tag = part.localName;
      const node = doc.createElement(/^h[1-6]$/.test(tag) ? tag : 'p');
      const alt = part.getAttribute('alt');
      const strong = tag === 'p' && part.firstElementChild?.localName === 'strong';
      const words = tag === 'img' ? (alt ? `Image: ${alt}` : 'Image (no alt text)') : part.textContent;
      (strong ? node.appendChild(doc.createElement('strong')) : node).textContent = words;
      if (!callout) node.setAttribute('style', BLOCK_MARGIN);
      if (tag === 'p' && ` style="${part.getAttribute('style')}"` === DESCRIPTION_STYLE)
        node.style.fontStyle = 'italic';
      return node;
    });
    if (!callout) return parts;
    const card = doc.createElement('div');
    card.setAttribute('style', CALLOUT_STYLE);
    card.append(...parts);
    return [card];
  });
}

export function exportCopy(active, html, readOnly, canExport = true) {
  const copy = canExport ? EXPORT_COPY : PREVIEW_COPY;
  return copy[!active ? 'empty' : !html ? 'blocked' : readOnly ? 'readOnly' : 'ready'];
}

/** @param {Matrix['gmail']} size */
export function gmailSizeCopy(size) {
  if (!size) return 'Gmail message size unavailable until preview is ready.';
  const kb = (bytes) => `${Number((bytes / 1024).toFixed(1))} KB`;
  const clipping = size.clipped ? 'May be clipped in Gmail' : 'Won’t be clipped';
  return `Gmail message size: ${kb(size.bytes)} of ${kb(size.limitBytes)} · ${clipping}`;
}

/** @param {Matrix['clients'][number]['client']} client @param {string} support */
export const clientLabel = (client, support) => `${CLIENT_NAMES[client]}: ${support}`;

/** @param {Matrix['blockers'][number]} finding @returns {Finding} */
export function compatibilityCopy({ blockId, client, code, feature, message, recommendation }) {
  const label = feature && (FEATURE_NAMES[feature] ?? feature.replace(/-/g, ' '));
  const detail = label && SUPPORT[code] ? `${SUPPORT[code]} ${label}.` : message;
  const text = detail + (recommendation ? ` ${recommendation}` : '');
  return { blockId, message: client === 'all' ? text : clientLabel(client, text) };
}
