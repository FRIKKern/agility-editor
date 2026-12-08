import { blockLabel } from '../canvas/grid.js';
import { isDataRecord } from '../model/intent.js';
import { assemblePublishProof } from '../ops/publish-proof.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {{
 *   section?: { blocks?: readonly Block[] }, rev?: string | number, docId?: string | number, bundle?: unknown,
 *   checking?: boolean, readOnly?: boolean
 * }} State */
/** @typedef {{ onCheck?: () => void, onPublishRequest?: () => void, onSelectBlock?: (id: string) => void }} Options */

const MIN_WIDTHS = 5;
const MAX_DRIFT_PX = 1;
const hasOwn = Object.hasOwn;

/** @param {unknown} value @param {PropertyKey} key */
function data(value, key) {
  if (!value || typeof value !== 'object') return;
  try {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (slot?.enumerable && hasOwn(slot, 'value')) return slot.value;
  } catch { return; }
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

const finite = Number.isFinite;
const validWidth = (width) => Number.isSafeInteger(width) && width > 0;
const validDrift = (drift) => finite(drift) && drift >= 0;

const text = (value) => typeof value === 'string';
const trimmed = (value) => text(value) ? value.trim() : '';
const named = (value) => Boolean(trimmed(value));
const identifier = (value) => named(value) || Number.isSafeInteger(value);
const verdict = (value) => value === 'pass' || value === 'fail';

const row = (required, optional = {}) => (value) => isDataRecord(value)
  && Reflect.ownKeys(value).every((key) => hasOwn(required, key) || hasOwn(optional, key))
  && Object.entries(required).every(([key, check]) => check(data(value, key)))
  && Object.entries(optional).every(([key, check]) => !hasOwn(value, key) || check(data(value, key)));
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

const lawResult = row({ id: named, status: (value) => verdict(value) || value === 'accepted',
  measured: finite, threshold: finite }, { accepted_by: (value) => text(value) && value.length > 0 });
const box = row({ block: named, x: finite, y: finite, w: validDrift, h: validDrift });
const diffRows = (frame) => list(row({ frame, width: validWidth, changed_px: validDrift }));
const snapshotDiffs = diffRows(named);
const judgeDiffs = diffRows(text);
const judgeProof = row({
  doc_id: named, rev: identifier, judge_version: named, judged_at: named, status: verdict,
  laws: list(lawResult), boxes: dictionary(dictionary(list(box))),
  outline: list(row({ level: Number.isInteger, text })), reading_order: list(text),
  contrast: list(row({ fg: text, bg: text, ratio: finite, min: finite, where: text })),
  stress: list(row({ case: text, status: verdict })),
  diffs: judgeDiffs,
});

function humanName(value) {
  if (!text(value)) return false;
  const name = value.normalize('NFKC').replace(/[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu, '').trim();
  return name.length > 0 && !/^(agent|bot|ai|auto)$/i.test(name);
}

function completeParity(boxes, diffs) {
  const pending = new Map();
  let pairs = 0;
  for (const [frame, byWidth] of Object.entries(boxes)) {
    const widths = Object.keys(byWidth);
    if (!widths.length || Object.values(byWidth).some((entries) =>
      !entries.length || new Set(entries.map(({ block }) => block)).size !== entries.length)) return false;
    pending.set(frame, new Set(widths));
    pairs += widths.length;
  }
  return diffs.length === pairs && new Set(diffs.map(({ width }) => width)).size >= MIN_WIDTHS
    && diffs.every(({ frame, width, changed_px }) =>
      changed_px <= MAX_DRIFT_PX && pending.get(frame)?.delete(String(width)));
}

function judgeReady(bundle, docId) {
  try {
    if (!judgeProof(bundle) || String(docId) !== bundle.doc_id) return false;
    structuredClone(bundle); // Reject proxies.
    const { status, laws, boxes, diffs } = bundle;
    const accepted = laws.filter((law) => law.status === 'accepted');
    return laws.length > 0 && new Set(laws.map(({ id }) => id)).size === laws.length
      && laws.every((law) => law.status !== 'fail') && accepted.every((law) => humanName(law.accepted_by))
      && (status === 'pass' || accepted.length > 0) && completeParity(boxes, diffs);
  } catch { return false; }
}

function snapshotReady(bundle, docId, drift) {
  const payload = data(bundle, 'canonicalPayload');
  if (!text(payload) || data(bundle, 'eligible') !== true || !(drift <= MAX_DRIFT_PX)) return false;
  try {
    if ('status' in bundle || 'doc_id' in bundle) return false;
    const { docId: id, doc, schema } = JSON.parse(payload);
    if (id !== String(docId) || (hasOwn(bundle, 'docId') && data(bundle, 'docId') !== id)) return false;
    const surfaces = data(bundle, 'surfaces');
    const stage = (key) => Object.fromEntries(['web', 'email', 'tui'].map((surface) =>
      [surface, data(data(surfaces, surface), key)]));
    const proof = assemblePublishProof({
      docId: id, rev: data(bundle, 'rev'), doc, schema, stage1: stage('checkpoint'), stage2: stage('overlay'),
    });
    if (proof.canonicalPayload !== payload || proof.stage !== data(bundle, 'stage')) return false;
    const parity = measureParity(proof);
    return parity?.count >= MIN_WIDTHS && parity.maxDrift <= MAX_DRIFT_PX;
  } catch { return false; }
}

function measureParity(bundle) {
  const widths = new Set();
  let maxDrift = 0;
  const parity = data(bundle, 'parity');
  const sources = [
    data(bundle, 'diffs'), data(parity, 'diffs'),
    data(data(data(data(bundle, 'surfaces'), 'web'), 'checkpoint'), 'diffs'),
  ];
  try {
    if (text(data(bundle, 'canonicalPayload'))
      ? sources.some((diffs = []) => !snapshotDiffs(diffs))
      : text(data(bundle, 'judge_version')) && !judgeDiffs(sources[0])) return;
  } catch { return; }
  for (const diff of sources.flatMap(rows)) {
    const width = data(diff, 'width');
    const drift = data(diff, 'changed_px');
    if (!validWidth(width) || !validDrift(drift)) continue;
    widths.add(width);
    maxDrift = Math.max(maxDrift, drift);
  }

  return widths.size ? { count: widths.size, maxDrift } : {
    count: data(parity, 'measuredWidths'), maxDrift: data(parity, 'maxDriftPx'),
  };
}

function parityReadout({ count, maxDrift }) {
  if (!validDrift(maxDrift)) return '';
  if (!validWidth(count)) return `Parity: max drift ${maxDrift} px.`;
  const coverage = count < MIN_WIDTHS ? `${count} of ${MIN_WIDTHS}` : count;
  return `Parity across ${coverage} widths (max drift ${maxDrift} px).`;
}

function findingText(finding) {
  const status = data(finding, 'status');
  let detail = trimmed(data(finding, 'message'));
  if (!detail && status === 'fail') {
    const measured = data(finding, 'measured');
    const threshold = data(finding, 'threshold');
    detail = finite(measured) && finite(threshold)
      ? `Check failed (measured ${measured}, limit ${threshold}).`
      : 'Check failed.';
  }
  if (!detail && status === 'accepted') detail = 'Accepted exception.';
  const prefix = trimmed(data(finding, 'code')) || trimmed(data(finding, 'id'));
  return (prefix ? `${prefix} — ` : '') + (detail || 'Needs review.');
}

/** @param {Document} doc */
function proofSlot(doc, tag, name) {
  const node = doc.createElement(tag);
  node.dataset.slot = `agility-proof-${name}`;
  return node;
}

/** @param {Document} doc @param {Options['onSelectBlock']} [onSelectBlock] */
function findingList(doc, name, label, onSelectBlock) {
  const group = proofSlot(doc, 'div', name);
  const heading = doc.createElement('h3');
  heading.textContent = label;
  const list = doc.createElement('ul');
  list.setAttribute('aria-label', label);
  group.append(heading, list);
  let previous = '';

  /** @param {object[]} findings @param {Map<string, Block>} blocks */
  function sync(findings, blocks) {
    const entries = findings.map((finding) => {
      const block = blocks.get(data(finding, 'blockId'));
      return { text: findingText(finding), id: block?.id, label: block && blockLabel(block) };
    });
    // Preserve focus on unchanged findings.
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
  const panel = proofSlot(doc, 'section', 'panel');
  panel.setAttribute('aria-label', 'Page proof');

  const status = proofSlot(doc, 'p', 'status');
  status.setAttribute('role', 'status');
  const parity = proofSlot(doc, 'p', 'parity');
  const blocking = findingList(doc, 'blockers', 'Blocking findings', onSelectBlock);
  const advisory = findingList(doc, 'warnings', 'Warnings', onSelectBlock);
  const check = createChromeButton(doc, 'Check page', () => onCheck?.());
  const publish = createChromeButton(doc, 'Publish request', () => onPublishRequest?.());
  panel.append(status, parity, blocking.group, advisory.group, check.host, publish.host);

  /** @param {State} [state] */
  function sync({ section, rev, docId, bundle, checking, readOnly } = {}) {
    const { blockers, warnings } = collectFindings(bundle);
    const proofRev = data(bundle, 'rev');
    const comparable = identifier(proofRev) && identifier(rev);
    const stale = comparable && String(proofRev) !== String(rev);
    const measure = measureParity(bundle);
    const proofClean = comparable && !stale && identifier(docId) && !blockers.length
      && (snapshotReady(bundle, docId, measure?.maxDrift) || judgeReady(bundle, docId));

    let nextStatus = 'Blocked';
    if (checking) nextStatus = 'Checking…';
    else if (!bundle) nextStatus = 'Unchecked';
    else if (stale) nextStatus = 'Out of date';
    else if (proofClean) nextStatus = readOnly ? 'Proof passed (read-only)' : 'Ready to publish';
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    const summary = measure ? parityReadout(measure) : 'Parity evidence is invalid.';
    if (parity.textContent !== summary) parity.textContent = summary;
    parity.hidden = !summary;

    check.setDisabled(checking || !onCheck);
    publish.setDisabled(readOnly || checking || !proofClean || !onPublishRequest);
    publish.slot.title = proofClean && readOnly ? 'Unavailable in read-only mode' : '';
    const blocks = new Map(rows(section?.blocks).map((block) => [block.id, block]));
    blocking.sync(blockers, blocks);
    advisory.sync(warnings, blocks);
  }

  sync();
  return { panel, sync };
}
