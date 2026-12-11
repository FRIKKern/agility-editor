import { planMailPreview } from '../core/mail-preview.js';
import { missingAltText } from '../model/image-name.js';
import { shortLabel } from '../model/short-label.js';
import { MAIL_STACK_WIDTH_PX, mailMessage } from '../ops/mail-compat.js';
import { formSummaryNote } from '../ops/mail-form.js';
import { renderMailHtml } from '../ops/mail-render.js';
import { fixingField } from './difference-focus.js';

/** @typedef {import('../ops/mail-transform.js').MailNode} MailNode */
/** `stops`: the finding stops the email being built. */
/** @typedef {{ message: string, blockId?: string, details?: string, fix?: string, stops?: true }} Finding */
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
  'svg-images': 'SVG images',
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

export const DARK_DESCRIPTION = 'Shows how clients like Apple Mail draw a message without its own colors. ' +
  'Gmail and Outlook use their own color inversion.';

/** An action's row leads with its name (nameDash), so only a link inside another block names its words.
 * @param {import('../ops/mail-render.js').MailFallback} fallback @param {boolean} isAction */
function fallbackCopy(fallback, isAction) {
  const { kind } = fallback;
  if (kind === 'relative-action' || kind === 'broken-anchor' || kind === 'ambiguous-anchor') {
    const { href, label } = fallback;
    const link = isAction || !label.trim() ? 'Links' : `“${shortLabel(label)}” links`;
    const issue = kind === 'relative-action' ? 'only works on the website'
      : `${kind === 'broken-anchor' ? 'has no target' : 'matches multiple anchors'} in this email`;
    return `${link} to ${href}, which ${issue}. Sent as plain text.`;
  }
  if (fallback.kind === 'image-no-alt') {
    return `${missingAltText(fallback.label.trim())}, so it is left out of the email. Add alt text to send it.`;
  }
  if (fallback.kind === 'duplicate-anchor') {
    return `Anchor “${fallback.slug}” is shared by several blocks, so it is left out of the email.`;
  }
  return FALLBACK_COPY[fallback.kind];
}

export function own(value, key) {
  return value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

function blockAt(path, blocks) {
  const match = /^(?:section\.)?blocks\[(\d+)\]$/.exec(path);
  return match ? blocks[Number(match[1])] : undefined;
}

/**
 * The email checkpoint of a section as a reader gets it, with its findings: first each block readers miss (`gaps`,
 * from `readerState`), then what the email loses or falls back on.
 * @param {unknown} section @param {unknown} context @param {unknown[]} blocks
 * @param {readonly Finding[]} [gaps]
 */
export function inspectSection(section, context, blocks, gaps = []) {
  let checkpoint;
  /** @type {Finding[]} */ const findings = gaps.map(({ blockId, message }) => ({ blockId, message }));
  /** @type {MailNode[]} */ let nodes = [];
  let html = '';
  /** @type {import('./mail-inbox-row.js').Envelope | undefined} */ let envelope;
  /** @type {import('../ops/mail-render.js').MailFallback[]} */ const fallbacks = [];
  // A page whose every block is left out for readers has no email to build; its gaps say why.
  if (gaps.length && !blocks.length) return { checkpoint, html, findings };
  const noteFallbacks = () => {
    for (const fallback of fallbacks.splice(0)) {
      const { blockId, kind } = fallback;
      const fix = fixingField(kind);
      const isAction = own(blocks.find((block) => own(block, 'id') === blockId), 'type') === 'action';
      findings.push({ blockId, message: fallbackCopy(fallback, isAction), ...(fix && { fix }) });
    }
  };
  try {
    ({ checkpoint } = planMailPreview(section, context));
    const { mail, preheader } = checkpoint;
    const { pageUrl } = mail.sectionData;
    for (const { reason, blockId } of mail.ledger.losses) findings.push({ message: reason, blockId });
    if (preheader.hiddenPadding) findings.push({ message: 'Inbox preview text ends with hidden spacer characters.' });
    nodes = mail.chunks.flatMap(({ nodes }) => nodes);
    if (!nodes.length) return { checkpoint: undefined, html, findings, omittedAll: true };
    for (const { id, intent, sourceType, content } of nodes) {
      if (sourceType === 'form') findings.push({ blockId: id, message: formSummaryNote(content, pageUrl) });
      if (intent.fallbackKind) {
        findings.push({ blockId: id, message: `Uses ${intent.fallbackKind.replace(/-/g, ' ')} as an email fallback.` });
      }
    }
    const stack = renderMailHtml(nodes, {
      expectedSpec: mail.ledger, sectionId: mail.id, fallbacks, bands: mail.bands, degradeAnchors: true, pageUrl,
    });
    // The message as sent opens with its hidden preheader (mail-inbox.js); the envelope says what the inbox shows.
    envelope = checkpoint.envelope;
    html = envelope.preheader.html + stack;
    noteFallbacks();
  } catch (error) {
    noteFallbacks();
    if (Array.isArray(error?.findings)) {
      for (const { code, path, message } of error.findings) {
        const row = /^rows\[(\d+)\]$/.exec(path);
        const node = row ? nodes[Number(row[1])] : undefined;
        const fix = fixingField(code, node?.sourceType);
        findings.push({ message, blockId: node?.id, ...(fix && { fix }), stops: true });
      }
      const order = new Map(blocks.map((block, index) => [own(block, 'id'), index]));
      /** @param {Finding} finding */
      const rank = ({ blockId }) => blockId === undefined ? -1 : order.get(blockId) ?? blocks.length;
      findings.push(...findings.splice(gaps.length).sort((a, b) => rank(a) - rank(b)));
    } else {
      const finding = error?.finding;
      const message = finding?.message ??
        (error instanceof Error ? error.message : 'Could not build the email preview.');
      const block = blockAt(finding?.path ?? '', blocks);
      const fix = fixingField(finding?.code, own(block, 'type'));
      findings.push({ message, blockId: own(block, 'id'), ...(fix && { fix }), stops: true });
    }
  }
  return { checkpoint, html, findings, envelope, sent: html && mailMessage(html) };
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
