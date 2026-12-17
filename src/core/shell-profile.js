import { isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isList, ownData, ownItems } from '../model/own-data.js';

/** @typedef {'page-builder' | 'email-composer' | 'tui-workspace' | 'word-doc'} ShellId */
/** @typedef {'freeform-grid' | 'linear-flow' | 'cell-grid'} LayoutMode */
/** @typedef {'web' | 'email' | 'tui'} PreviewTarget */
/** @typedef {Readonly<{ inspector: boolean, fieldBinding: boolean, inlineNewField: boolean }>} Capabilities */
/** @typedef {Readonly<{
 *   id: ShellId, layoutMode: LayoutMode, allowedBlockKinds: readonly string[],
 *   capabilities: Capabilities, previewTargets: readonly PreviewTarget[]
 * }>} ShellProfile */

const PROSE = ['heading', 'paragraph', 'text', 'rich-text', 'quote'];
const MEDIA = ['figure', 'image'];
const ACTIONS = ['action', 'link', 'button'];

/** @param {ShellProfile} profile @returns {ShellProfile} */
function defineProfile(profile) {
  return Object.freeze({
    ...profile,
    allowedBlockKinds: Object.freeze(['section', ...profile.allowedBlockKinds]),
    capabilities: Object.freeze(profile.capabilities),
    previewTargets: Object.freeze(profile.previewTargets),
  });
}

/** A block kind allowlist governs authoring. Existing blocks outside it stay in the document. */
export const SHELL_PROFILES = Object.freeze({
  'page-builder': defineProfile({
    id: 'page-builder', layoutMode: 'freeform-grid',
    allowedBlockKinds: [
      ...Object.keys(BLOCK_CONTRACTS), 'text', 'rich-text', 'link', 'button', 'list', 'table', 'form',
    ],
    capabilities: { inspector: true, fieldBinding: true, inlineNewField: true },
    previewTargets: ['web', 'email', 'tui'],
  }),
  'email-composer': defineProfile({
    id: 'email-composer', layoutMode: 'linear-flow',
    allowedBlockKinds: [...PROSE, ...MEDIA, ...ACTIONS, 'callout'],
    capabilities: { inspector: true, fieldBinding: true, inlineNewField: false },
    previewTargets: ['email'],
  }),
  'tui-workspace': defineProfile({
    id: 'tui-workspace', layoutMode: 'cell-grid',
    allowedBlockKinds: [...PROSE, ...MEDIA, ...ACTIONS, 'callout', 'list'],
    capabilities: { inspector: true, fieldBinding: true, inlineNewField: true },
    previewTargets: ['tui'],
  }),
  'word-doc': defineProfile({
    id: 'word-doc', layoutMode: 'linear-flow',
    allowedBlockKinds: [...PROSE, ...MEDIA, 'list', 'table'],
    capabilities: { inspector: false, fieldBinding: false, inlineNewField: false },
    previewTargets: ['web'],
  }),
});

/** @param {unknown} id @returns {ShellProfile} */
export function getShellProfile(id) {
  if (typeof id !== 'string' || !Object.hasOwn(SHELL_PROFILES, id)) throw new RangeError('Unknown shell profile');
  return SHELL_PROFILES[id];
}

const PROJECTIONS = /** @type {const} */ ({
  'freeform-grid': 'section-frames',
  'linear-flow': 'reading-order',
  'cell-grid': 'terminal-cells',
});

/** @typedef {{ kind: 'layout-projection', from: LayoutMode, to: LayoutMode,
 *   strategy: typeof PROJECTIONS[LayoutMode] }} Adaptation */
/** @typedef {{ code: 'block-kind-unavailable' | 'binding-read-only', path: string, blockId: string,
 *   blockKind: string, message: string }} Warning */

/** The length a list holds as its own data; none when a trap throws. @param {unknown[]} list */
function ownLength(list) {
  try {
    return Object.getOwnPropertyDescriptor(list, 'length')?.value;
  } catch {
    return undefined;
  }
}

/** Reads the document and its blocks as own data: a prototype, an accessor or a proxy trap supplies no key, and a
 * hole in a list is no block. @param {unknown} doc @param {ShellProfile} target @returns {Warning[]} */
function switchWarnings(doc, target) {
  const root = isRecord(doc) && ownData(doc);
  if (!root) throw new TypeError('Expected a Universal Block document');
  if ('blocks' in root && 'sections' in root) {
    throw new TypeError('Expected one root block or section list');
  }
  /** @type {Warning[]} */
  const warnings = [];
  const allowedKinds = new Set(target.allowedBlockKinds);

  /** @param {unknown} blocks @param {string} path @param {boolean} editable @param {boolean} [sections] */
  function visitList(blocks, path, editable, sections = false) {
    const length = isList(blocks) ? ownLength(blocks) : undefined;
    if (typeof length !== 'number') throw new TypeError(`Expected an ordered list at ${path}`);
    const items = ownItems(blocks);
    for (const [at, [index, block]] of items.entries()) {
      visit(index === at ? block : undefined, `${path}[${at}]`, editable, sections);
    }
    if (items.length < length) visit(undefined, `${path}[${items.length}]`, editable, sections);
  }

  /** @param {unknown} block @param {string} path @param {boolean} parentEditable @param {boolean} [section] */
  function visit(block, path, parentEditable, section = false) {
    const data = isRecord(block) && ownData(block);
    if (!data) throw new TypeError(`Expected an identified block at ${path}`);
    const { id, type = section ? 'section' : undefined, binding } = data;
    if (typeof id !== 'string' || !id || typeof type !== 'string' || !type) {
      throw new TypeError(`Expected a block id and type at ${path}`);
    }
    const supported = allowedKinds.has(type);
    const editable = parentEditable && supported;
    const blockRef = { blockId: id, blockKind: type };
    if (!supported) warnings.push({
      code: 'block-kind-unavailable', path, ...blockRef,
      message: 'Keep the original block in reading order as read-only content.',
    });
    if (binding != null && (!editable || !target.capabilities.fieldBinding)) warnings.push({
      code: 'binding-read-only', path: `${path}.binding`, ...blockRef,
      message: 'Keep the existing Document Field binding in read-only mode.',
    });
    if (type === 'section' || 'blocks' in data) visitList(data.blocks, `${path}.blocks`, editable);
  }

  if (root.type === 'section') visit(root, 'doc', true);
  else if ('sections' in root) visitList(root.sections, 'doc.sections', true, true);
  else visitList(root.blocks, 'doc.blocks', true);
  return warnings;
}

/**
 * Describe a view switch over the exact same document, including its layout, schema and values.
 * Warnings describe the destination in reading order, including existing limitations on same-shell switches.
 * Layout adaptations address the view. The caller keeps the canonical data and all of its section frames.
 * @template T @param {T} doc @param {ShellId} fromId @param {ShellId} toId
 */
export function planShellSwitch(doc, fromId, toId) {
  const from = getShellProfile(fromId);
  const to = getShellProfile(toId);
  /** @type {Adaptation[]} */
  const adaptations = from.layoutMode === to.layoutMode ? [] : [{
    kind: 'layout-projection', from: from.layoutMode, to: to.layoutMode, strategy: PROJECTIONS[to.layoutMode],
  }];
  return { doc, from, to, warnings: switchWarnings(doc, to), adaptations };
}
