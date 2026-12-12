import { isRecord } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';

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

/** @param {unknown} doc @param {ShellProfile} target @returns {Warning[]} */
function switchWarnings(doc, target) {
  if (!isRecord(doc)) throw new TypeError('Expected a Universal Block document');
  if (Object.hasOwn(doc, 'blocks') && Object.hasOwn(doc, 'sections')) {
    throw new TypeError('Expected one root block or section list');
  }
  /** @type {Warning[]} */
  const warnings = [];
  const allowedKinds = new Set(target.allowedBlockKinds);

  /** @param {unknown} blocks @param {string} path @param {boolean} editable @param {boolean} [sections] */
  function visitList(blocks, path, editable, sections = false) {
    if (!Array.isArray(blocks)) throw new TypeError(`Expected an ordered list at ${path}`);
    for (const [index, block] of blocks.entries()) visit(block, `${path}[${index}]`, editable, sections);
  }

  /** @param {unknown} block @param {string} path @param {boolean} parentEditable @param {boolean} [section] */
  function visit(block, path, parentEditable, section = false) {
    if (!isRecord(block)) throw new TypeError(`Expected an identified block at ${path}`);
    const { id, type = section ? 'section' : undefined, binding } = block;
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
    if (type === 'section' || Object.hasOwn(block, 'blocks')) visitList(block.blocks, `${path}.blocks`, editable);
  }

  if (doc.type === 'section') visit(doc, 'doc', true);
  else if (Object.hasOwn(doc, 'sections')) visitList(doc.sections, 'doc.sections', true, true);
  else visitList(doc.blocks, 'doc.blocks', true);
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
