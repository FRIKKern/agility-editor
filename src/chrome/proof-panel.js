import { blockLabel } from '../canvas/grid.js';
import { isDataRecord } from '../model/intent.js';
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
 *   warnings?: readonly Finding[], diffs?: readonly Diff[], parity?: Parity,
 *   surfaces?: { web?: { checkpoint?: { diffs?: readonly Diff[] } } }
 * }} Proof */
/** @typedef {{
 *   section?: { blocks?: readonly Block[] }, rev?: string | number, docId?: string | number, bundle?: Proof,
 *   checking?: boolean, readOnly?: boolean
 * }} State */
/** @typedef {{ onCheck?: () => void, onPublishRequest?: () => void, onSelectBlock?: (id: string) => void }} Options */

const TARGET_WIDTHS = 5;
const MAX_DRIFT_PX = 1;

/** @param {unknown} value @param {PropertyKey} key */
function data(value, key) {
  if (value === null || typeof value !== 'object') return;
  try {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (slot?.enumerable && Object.hasOwn(slot, 'value')) return slot.value;
  } catch { /* Ignore unreadable slots. */ }
}

/** @template {object} T @param {readonly T[]} [items] @returns {T[]} */
function rows(items) {
  try {
    if (!Array.isArray(items)) return [];
    return Object.keys(items).filter((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < items.length)
      .map((key) => data(items, key)).filter((item) => item && typeof item === 'object');
  } catch {
    return [];
  }
}

/** @param {Proof} [bundle] */
function collectFindings(bundle) {
  const blockers = rows(data(bundle, 'blockers'));
  const warnings = rows(data(bundle, 'warnings'));
  for (const finding of rows(data(bundle, 'findings'))) {
    (data(finding, 'severity') === 'warning' ? warnings : blockers).push(finding);
  }
  for (const law of rows(data(bundle, 'laws'))) {
    const status = data(law, 'status');
    if (status === 'fail') blockers.push(law);
    if (status === 'accepted') warnings.push(law);
  }
  return { blockers, warnings };
}

/** @param {number} width */
const validWidth = (width) => Number.isSafeInteger(width) && width > 0;
/** @param {number} drift */
const validDrift = (drift) => Number.isFinite(drift) && drift >= 0;

// Mirror the publish wall's judge evidence contract for the human action in this panel.
const text = (value) => typeof value === 'string';
const named = (value) => text(value) && value.trim().length > 0;
const identifier = (value) => named(value) || Number.isSafeInteger(value);
const verdict = (value) => value === 'pass' || value === 'fail';

const row = (required, optional = {}) => (value) => isDataRecord(value)
  && Reflect.ownKeys(value).every((key) => Object.hasOwn(required, key) || Object.hasOwn(optional, key))
  && Object.entries(required).every(([key, check]) => check(data(value, key)))
  && Object.entries(optional).every(([key, check]) => !Object.hasOwn(value, key) || check(data(value, key)));
const dictionary = (check) => (value) => isDataRecord(value)
  && Reflect.ownKeys(value).every((key) => typeof key === 'string' && check(data(value, key)));
const list = (check) => (value) => {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype
    || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let index = 0; index < value.length; index++) {
    if (!check(data(value, index))) return false;
  }
  return true;
};

const finite = Number.isFinite;
const lawResult = row({ id: named, status: (value) => verdict(value) || value === 'accepted',
  measured: finite, threshold: finite }, { accepted_by: (value) => text(value) && value.length > 0 });
const box = row({ block: named, x: finite, y: finite, w: validDrift, h: validDrift });
const judgeProof = row({
  doc_id: named, rev: identifier, judge_version: named, judged_at: named, status: verdict,
  laws: list(lawResult), boxes: dictionary(dictionary(list(box))),
  outline: list(row({ level: Number.isInteger, text })), reading_order: list(text),
  contrast: list(row({ fg: text, bg: text, ratio: finite, min: finite, where: text })),
  stress: list(row({ case: text, status: verdict })),
  diffs: list(row({ frame: text, width: validWidth, changed_px: validDrift })),
});

function humanName(value) {
  if (!text(value)) return false;
  const name = value.normalize('NFKC').replace(/[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu, '').trim();
  return name.length > 0 && !/^(agent|bot|ai|auto)$/i.test(name);
}

function completeParity(boxes, diffs) {
  const pending = new Map();
  let pairs = 0;
  for (const [frame, measurements] of Object.entries(boxes)) {
    const widths = Object.keys(measurements);
    if (!widths.length || Object.values(measurements).some((entries) =>
      !entries.length || new Set(entries.map(({ block }) => block)).size !== entries.length)) return false;
    pending.set(frame, new Set(widths));
    pairs += widths.length;
  }
  return diffs.length === pairs && new Set(diffs.map(({ width }) => width)).size >= TARGET_WIDTHS
    && diffs.every(({ frame, width, changed_px }) =>
      changed_px <= MAX_DRIFT_PX && pending.get(frame)?.delete(String(width)));
}

function judgeReady(bundle, docId = data(bundle, 'doc_id')) {
  try {
    if (!judgeProof(bundle) || !identifier(docId) || String(docId) !== bundle.doc_id) return false;
    // Reject proxies after validating the data slots.
    structuredClone(bundle);
    const { status, laws, boxes, diffs } = bundle;
    const accepted = laws.filter((law) => law.status === 'accepted');
    return laws.length > 0 && new Set(laws.map(({ id }) => id)).size === laws.length
      && laws.every((law) => law.status !== 'fail') && accepted.every((law) => humanName(law.accepted_by))
      && (status === 'pass' || accepted.length > 0) && completeParity(boxes, diffs);
  } catch {
    return false;
  }
}

/** @param {Proof} [bundle] */
function parityReadout(bundle) {
  const widths = new Set();
  let maxDrift = 0;
  const parity = data(bundle, 'parity');
  const checkpoint = data(data(data(bundle, 'surfaces'), 'web'), 'checkpoint');
  const diffs = [data(bundle, 'diffs'), data(parity, 'diffs'), data(checkpoint, 'diffs')].flatMap(rows);
  for (const diff of diffs) {
    const width = data(diff, 'width');
    const drift = data(diff, 'changed_px');
    if (!validWidth(width) || !validDrift(drift)) continue;
    widths.add(width);
    maxDrift = Math.max(maxDrift, drift);
  }

  let count = widths.size;
  if (!count) {
    const measuredWidths = data(parity, 'measuredWidths');
    const maxDriftPx = data(parity, 'maxDriftPx');
    if (!validDrift(maxDriftPx)) return '';
    if (!validWidth(measuredWidths)) return `Parity: max drift ${maxDriftPx} px.`;
    count = measuredWidths;
    maxDrift = maxDriftPx;
  }
  const coverage = count < TARGET_WIDTHS ? `${count} of ${TARGET_WIDTHS}` : String(count);
  return `Parity across ${coverage} widths (max drift ${maxDrift} px).`;
}

/** @param {unknown} value */
const trimmed = (value) => typeof value === 'string' ? value.trim() : '';

/** @param {Finding} finding */
function findingText(finding) {
  const status = data(finding, 'status');
  let detail = trimmed(data(finding, 'message'));
  if (!detail && status === 'fail') {
    const measured = data(finding, 'measured');
    const threshold = data(finding, 'threshold');
    detail = Number.isFinite(measured) && Number.isFinite(threshold)
      ? `Check failed (measured ${measured}, limit ${threshold}).`
      : 'Check failed.';
  }
  if (!detail && status === 'accepted') detail = 'Accepted exception.';
  const prefix = trimmed(data(finding, 'code')) || trimmed(data(finding, 'id'));
  return (prefix ? `${prefix} — ` : '') + (detail || 'Needs review.');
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
      const block = blocks.get(data(finding, 'blockId'));
      return { text: findingText(finding), id: block?.id, label: block ? blockLabel(block) : undefined };
    });
    // Preserve focus when the findings stay the same.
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
  function sync({ section, rev, docId, bundle, checking, readOnly } = {}) {
    const { blockers, warnings } = collectFindings(bundle);
    const proofRev = data(bundle, 'rev');
    const hasRevisions = identifier(proofRev) && identifier(rev);
    const stale = hasRevisions && String(proofRev) !== String(rev);
    const snapshotEligible = data(bundle, 'eligible') === true
      && data(bundle, 'status') === undefined && data(bundle, 'doc_id') === undefined;
    const proofClean = hasRevisions && !stale && blockers.length === 0
      && (snapshotEligible || judgeReady(bundle, docId));

    let nextStatus = 'Blocked';
    if (checking) nextStatus = 'Checking…';
    else if (!bundle) nextStatus = 'Unchecked';
    else if (stale) nextStatus = 'Out of date';
    else if (proofClean) nextStatus = readOnly ? 'Proof passed (read-only)' : 'Ready to publish';
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    const summary = parityReadout(bundle);
    if (parity.textContent !== summary) parity.textContent = summary;
    parity.hidden = !summary;

    check.setDisabled(Boolean(checking) || !onCheck);
    publish.setDisabled(Boolean(readOnly || checking) || !proofClean || !onPublishRequest);
    publish.slot.title = proofClean && readOnly ? 'Unavailable in read-only mode' : '';
    const blocks = new Map(rows(section?.blocks).map((block) => [block.id, block]));
    blockingList.sync(blockers, blocks);
    warningList.sync(warnings, blocks);
  }

  sync();
  return { panel, sync };
}
