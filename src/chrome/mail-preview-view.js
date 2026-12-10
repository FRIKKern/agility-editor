import { planMailPreview } from '../core/mail-preview.js';
import { MAIL_STACK_WIDTH_PX } from '../ops/mail-compat.js';
import { formSummaryNote } from '../ops/mail-form.js';
import { renderMailHtml } from '../ops/mail-render.js';

/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** @typedef {{ message: string, blockId?: string, details?: string }} Finding */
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

const DARK = 'dark-mode-token-switching';

// What a reader may see, in an author's words; the checks' own wording becomes the Details.
const PLAIN = {
  [DARK]: "In dark mode, the app ignores this email's dark colors and may pick its own.",
  'apple-mail-dark-tokens': "This email doesn't set a complete dark color scheme, so the app may recolor it.",
  'outlook-mso-wrap': 'The email may stretch across the whole window instead of keeping its width.',
  'mail-safe-stack': `The email lacks a ${MAIL_STACK_WIDTH_PX} px width cap and may not shrink to fit narrow screens.`,
  'mail-html': "The email's HTML is malformed, so nothing else could be checked.",
};

const EXPORT_COPY = {
  empty: ['Select a section to preview it as an email.', 'Select a section to export email HTML'],
  blocked: ['Email preview unavailable. Fix the issues below to export.',
    'Fix the issues below before exporting email HTML'],
  readOnly: ['Email preview ready. Export is disabled in read-only mode.', 'Export is disabled in read-only mode'],
  ready: ['Email preview ready to export.', 'Export email HTML'],
};

const PREVIEW_COPY = {
  empty: EXPORT_COPY.empty,
  blocked: ['Email preview unavailable. Fix the issues below.', ''],
  readOnly: ['Email preview ready.', ''],
  ready: ['Email preview ready.', ''],
};

// Differences from Web (ADR 0008 Stage 1).
const FALLBACK_COPY = {
  'image-omitted': 'Image left out. Add one to show it in Email.',
  'image-description': 'Image shown as its description: an email cannot carry an image saved inside the page. ' +
    'Give the image a web address to show it.',
  'page-top-link': 'Link to the top of the page left out: an email has no page top.',
};

export const IMAGES_COPY = {
  blocked: 'Images are not loaded, as most mail apps do until you allow them.',
  loaded: 'Images load from their web addresses; nothing else in the email runs or loads.',
};

const DARK_NOTE = 'Text contrast in dark mode isn’t checked here: it depends on the colors each mail app picks. ' +
  'To check it, send yourself a test email and open it in dark mode.';

export const DARK_DESCRIPTION = 'Shows how clients like Apple Mail draw a message without its own colors. ' +
  'Gmail and Outlook use their own color inversion.';

const ANCHOR_CONFLICT_CODES = new Set(['duplicate-anchor', 'ambiguous-anchor']);

export const MAIL_PREVIEW_MARKUP = `
<section data-slot="agility-mail-preview-panel" aria-label="Email preview">
  <ui-segmented-control data-slot="segmented-control" aria-label="Preview width" value="desktop">
    <ui-segmented-control-indicator data-slot="segmented-control-indicator"></ui-segmented-control-indicator>
    <ui-segmented-control-item data-slot="segmented-control-item" value="desktop">Desktop</ui-segmented-control-item>
    <ui-segmented-control-item data-slot="segmented-control-item" value="mobile">Mobile</ui-segmented-control-item>
  </ui-segmented-control>
  <ui-field data-slot="field" title="Show the email dark and check dark-mode client support and color contrast"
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
    <div data-slot="agility-mail-images" hidden style="margin-block-end: calc(var(--ui-spacing, 0.25rem)*3);">
      <p style="margin-block: 0 calc(var(--ui-spacing, 0.25rem)*2);"></p>
    </div>
    <div data-slot="agility-mail-content" role="region" aria-label="Email content preview"></div>
    <div data-slot="agility-mail-source" hidden
      style="position: relative; margin-block-start: calc(var(--ui-spacing, 0.25rem)*3);">
      <pre hidden style="white-space: pre-wrap; overflow-wrap: anywhere;"></pre>
    </div>
  </div>
  <section aria-label="Email checks" hidden>
    <h3>Client support</h3>
    <ul data-slot="agility-mail-clients"></ul>
    <p data-slot="agility-mail-budget"></p>
    <p data-slot="agility-mail-dark-note" hidden>${DARK_NOTE}</p>
    <ul data-slot="agility-mail-findings" aria-label="Email checks to review"></ul>
  </section>
</section>`;

export function own(value, key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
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
    html = renderMailHtml(nodes, { expectedSpec: mail.ledger, sectionId: mail.id, fallbacks, bands: mail.bands });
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

export function exportCopy(active, html, readOnly, canExport = true, listDifferences = true) {
  if (active && !html && !canExport && !listDifferences) {
    return ['Email preview unavailable. See Differences from Web above.', ''];
  }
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

/** @param {Matrix['blockers'][number]} finding A dark-mode finding only changes colors when dark mode is on. */
const darkOnly = ({ code, feature }) => code === 'apple-mail-dark-tokens' || feature === DARK;

/**
 * One client's line under Client support. Dark-mode findings alone say so, never "Limited support".
 * @param {Matrix['clients'][number]['client']} client @param {Matrix['blockers']} blockers
 * @param {Matrix['warnings']} warnings @param {boolean} checked
 */
export function clientSupport(client, blockers, warnings, checked) {
  const applies = (finding) => finding.client === client || finding.client === 'all';
  const limits = warnings.filter(applies);
  const support = blockers.some(applies) ? 'Needs review' : limits.length && limits.every(darkOnly)
    ? 'Dark mode may differ' : limits.length ? 'Limited support' : checked ? 'No issues' : 'Not checked yet';
  return clientLabel(client, support);
}

/** @param {string[]} names "A, B and C" */
const listed = (names) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];

/**
 * Each finding in an author's words, said once for every client that shares it; the developer's fix goes under
 * Details. Gmail web and Gmail mobile together read as Gmail.
 * @param {Matrix['blockers']} matrixFindings @returns {Finding[]}
 */
export function compatibilityCopy(matrixFindings) {
  /** @type {Map<string, Finding & { clients: string[] }>} */ const groups = new Map();
  for (const { blockId, client, code, feature, message, recommendation } of matrixFindings) {
    const label = feature && (FEATURE_NAMES[feature] ?? feature.replace(/-/g, ' '));
    const text = (feature === DARK && code === 'mail-feature-fallback' ? PLAIN[DARK] : PLAIN[code]) ??
      (label && SUPPORT[code] ? `${SUPPORT[code]} ${label}.` : message);
    const details = recommendation ?? (PLAIN[code] ? `${message}.` : undefined);
    const key = JSON.stringify([blockId, text, details]);
    const group = groups.get(key) ?? { ...(blockId === undefined ? {} : { blockId }),
      message: text, details, clients: [] };
    groups.set(key, group);
    if (client !== 'all') group.clients.push(CLIENT_NAMES[client]);
  }
  return [...groups.values()].map(({ clients, message, ...finding }) => {
    const gmail = ['Gmail web', 'Gmail mobile'];
    const names = gmail.every((name) => clients.includes(name))
      ? clients.flatMap((name) => name === gmail[0] ? ['Gmail'] : name === gmail[1] ? [] : [name]) : clients;
    return { ...finding, message: names.length ? `${listed(names)}: ${message}` : message };
  });
}
