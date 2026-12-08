import { blockLabel } from '../canvas/grid.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{
 *   code?: string, id?: string, message?: string, blockId?: string, severity?: string,
 *   status?: string, measured?: number, threshold?: number
 * }} Finding */
/** @typedef {{ width?: number, changed_px?: number }} Diff */
/** @typedef {{ diffs?: readonly Diff[], measuredWidths?: number, maxDriftPx?: number }} Parity */
/** @typedef {{
 *   rev?: string | number, status?: string, eligible?: boolean,
 *   blockers?: readonly Finding[], findings?: readonly Finding[], laws?: readonly Finding[],
 *   warnings?: readonly Finding[], diffs?: readonly Diff[], parity?: Parity
 * }} Proof */
/** @typedef {{
 *   section?: { blocks?: readonly Block[] }, rev?: string | number, bundle?: Proof,
 *   checking?: boolean, readOnly?: boolean
 * }} State */
/** @typedef {{ onCheck?: () => void, onPublishRequest?: () => void, onSelectBlock?: (id: string) => void }} Options */

const TARGET_WIDTHS = 5;

/** @template {object} T @param {readonly T[]} [items] @returns {T[]} */
function rows(items) {
  return Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : [];
}

/** @param {Proof} [bundle] */
function collectFindings(bundle) {
  const blockers = rows(bundle?.blockers);
  const warnings = rows(bundle?.warnings);
  for (const finding of rows(bundle?.findings)) {
    (finding.severity === 'warning' ? warnings : blockers).push(finding);
  }
  for (const law of rows(bundle?.laws)) {
    if (law.status === 'fail') blockers.push(law);
    if (law.status === 'accepted') warnings.push(law);
  }
  return { blockers, warnings };
}

/** @param {number} width */
const validWidth = (width) => Number.isSafeInteger(width) && width > 0;
/** @param {number} drift */
const validDrift = (drift) => Number.isFinite(drift) && drift >= 0;

/** @param {Proof} [bundle] */
function parityReadout(bundle) {
  const widths = new Set();
  let maxDrift = 0;
  for (const { width, changed_px } of [...rows(bundle?.diffs), ...rows(bundle?.parity?.diffs)]) {
    if (!validWidth(width) || !validDrift(changed_px)) continue;
    widths.add(width);
    maxDrift = Math.max(maxDrift, changed_px);
  }

  let count = widths.size;
  if (!count) {
    const { measuredWidths, maxDriftPx } = bundle?.parity ?? {};
    if (!validDrift(maxDriftPx)) return '';
    if (!validWidth(measuredWidths)) return `Parity (max drift ${maxDriftPx} px).`;
    count = measuredWidths;
    maxDrift = maxDriftPx;
  }
  const coverage = count < TARGET_WIDTHS ? `${count} of ${TARGET_WIDTHS}` : String(count);
  return `Parity across ${coverage} widths (max drift ${maxDrift} px).`;
}

/** @param {unknown} value */
const trimmed = (value) => typeof value === 'string' ? value.trim() : '';

/** @param {Finding} finding */
function findingText({ code, id, message, status, measured, threshold }) {
  let detail = trimmed(message);
  if (!detail && status === 'fail') {
    detail = Number.isFinite(measured) && Number.isFinite(threshold)
      ? `Check failed (measured ${measured}, limit ${threshold}).`
      : 'This check failed.';
  }
  if (!detail && status === 'accepted') detail = 'This check has an accepted exception.';
  return `${trimmed(code) || trimmed(id) || 'proof-finding'} — ${detail || 'This finding needs review.'}`;
}

/**
 * @param {Document} doc @param {string} slot @param {string} label
 * @param {Options['onSelectBlock']} [onSelectBlock]
 */
function createFindingList(doc, slot, label, onSelectBlock) {
  const group = doc.createElement('div');
  group.dataset.slot = slot;
  const heading = doc.createElement('h3');
  heading.textContent = label;
  const list = doc.createElement('ul');
  list.setAttribute('aria-label', label);
  group.append(heading, list);
  let previous = '';

  /** @param {Finding[]} findings @param {Map<string, Block>} blocks */
  function sync(findings, blocks) {
    const entries = findings.map((finding) => {
      const block = blocks.get(finding.blockId);
      return { text: findingText(finding), id: block?.id, label: block ? blockLabel(block) : undefined };
    });
    // Keep focused selection controls mounted when a sync leaves the rendered findings unchanged.
    const next = JSON.stringify(entries);
    if (next === previous) return;
    const items = entries.map(({ text, id, label }) => {
      const item = doc.createElement('li');
      const description = doc.createElement('p');
      description.textContent = text;
      item.append(description);
      if (id !== undefined) {
        const select = createChromeButton(doc, `Select ${label}`, () => onSelectBlock?.(id));
        select.setDisabled(!onSelectBlock);
        item.append(select.host);
      }
      return item;
    });
    previous = next;
    list.replaceChildren(...items);
    group.hidden = items.length === 0;
  }

  return { group, sync };
}

/** @param {Document} doc @param {Options} [options] */
export function createProofPanel(doc, { onCheck, onPublishRequest, onSelectBlock } = {}) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-proof-panel';
  panel.setAttribute('aria-label', 'Page proof');

  const status = doc.createElement('p');
  status.dataset.slot = 'agility-proof-status';
  status.setAttribute('role', 'status');
  const parity = doc.createElement('p');
  parity.dataset.slot = 'agility-proof-parity';
  const blockingList = createFindingList(doc, 'agility-proof-blockers', 'Blocking findings', onSelectBlock);
  const warningList = createFindingList(doc, 'agility-proof-warnings', 'Warnings', onSelectBlock);
  const check = createChromeButton(doc, 'Check page', () => onCheck?.());
  const publish = createChromeButton(doc, 'Publish request', () => onPublishRequest?.());
  panel.append(status, parity, blockingList.group, warningList.group, check.host, publish.host);

  /** @param {State} [state] */
  function sync({ section, rev, bundle, checking, readOnly } = {}) {
    const { blockers, warnings } = collectFindings(bundle);
    const hasRevisions = bundle?.rev != null && rev != null;
    const stale = hasRevisions && String(bundle.rev) !== String(rev);
    const passes = (bundle?.status === 'pass' || bundle?.eligible === true)
      && bundle?.status !== 'fail' && bundle?.eligible !== false;
    const proofClean = hasRevisions && !stale && passes && blockers.length === 0;

    let nextStatus = 'Blocked';
    if (checking) nextStatus = 'Checking...';
    else if (!bundle) nextStatus = 'Unchecked';
    else if (stale) nextStatus = 'Out of date';
    else if (proofClean) nextStatus = 'Ready to publish';
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    const summary = parityReadout(bundle);
    if (parity.textContent !== summary) parity.textContent = summary;
    parity.hidden = !summary;

    check.setDisabled(Boolean(checking) || !onCheck);
    publish.setDisabled(Boolean(readOnly || checking) || !proofClean || !onPublishRequest);
    const blocks = new Map(rows(section?.blocks).map((block) => [block.id, block]));
    blockingList.sync(blockers, blocks);
    warningList.sync(warnings, blocks);
  }

  sync();
  return { panel, sync };
}
