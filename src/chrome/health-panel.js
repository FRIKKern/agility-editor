import { blockLabel } from '../canvas/grid.js';
import { auditUniversalA11y } from '../core/a11y-audit.js';
import { reportDocStats } from '../core/doc-stats.js';
import { extractLinkGraph, validateLinkGraph } from '../core/link-graph.js';
import { isRecord } from '../model/binding.js';
import { isTier1Surface, toLegacySurfaceId } from '../model/surface-id.js';
import { createChromeButton } from './button.js';

/** @typedef {import('../model/binding.js').BindingBlock} Block */
/** @typedef {import('../model/binding.js').DocSchema} Schema */
/** @typedef {import('../model/binding.js').DocValues} Record */
/** @typedef {{ doc?: unknown, section?: unknown, surface?: unknown, tree?: unknown }} HealthState */
/** @typedef {{ message: string, id?: string, label?: string }} Row */

const NO_PAGE = 'No page loaded.';
const MAX_LABEL_LENGTH = 40;
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });
// Link graph paths quote member names that cannot use dot notation.
const PATH_MEMBER = /(?:^|\.)([\w-]+)|\[(\d+|"(?:[^"\\]|\\.)*")\]/g;

/** @param {unknown} input */
function asPage(input) {
  if (Array.isArray(input)) return { blocks: input };
  if (isRecord(input) && (Array.isArray(input.blocks) || Array.isArray(input.sections))) return input;
}

/** @param {Record | undefined} page @returns {unknown[]} */
function blocksOf(page) {
  if (Array.isArray(page?.sections)) {
    return page.sections.flatMap((part) => isRecord(part) && Array.isArray(part.blocks) ? part.blocks : []);
  }
  return Array.isArray(page?.blocks) ? page.blocks : [];
}

/** @param {unknown} block @returns {block is Block} */
function isBlock(block) {
  return isRecord(block) && typeof block.id === 'string' && Boolean(block.id.trim())
    && typeof block.type === 'string' && Boolean(block.type.trim());
}

// Stats needs valid block arrays. The audits still receive the original block entries and link paths.
/** @param {unknown[]} blocks @returns {Block[]} */
function statsBlocks(blocks) {
  return blocks.filter(isBlock).map((block) => Array.isArray(block.blocks)
    ? { ...block, blocks: statsBlocks(block.blocks) } : block);
}

/** @param {Map<string, number>} counts @param {unknown[]} blocks */
function countBlockIds(counts, blocks) {
  for (const block of blocks) {
    if (!isBlock(block)) continue;
    counts.set(block.id, (counts.get(block.id) ?? 0) + 1);
    if (Array.isArray(block.blocks)) countBlockIds(counts, block.blocks);
  }
}

/** @param {Record} view @param {Record} section */
function activeBlockList(view, section) {
  if (Array.isArray(view.sections)) {
    const index = view.sections.findIndex((part) => part === section
      || (typeof section.id === 'string' && isRecord(part) && part.id === section.id));
    const part = view.sections[index];
    if (isRecord(part) && Array.isArray(part.blocks)) {
      return { blocks: part.blocks, prefix: `sections[${index}].blocks[` };
    }
  } else if (Array.isArray(view.blocks)) {
    if (view.type === 'section' && typeof view.id === 'string' && typeof section.id === 'string'
      && view.id !== section.id) return;
    return { blocks: view.blocks, prefix: 'blocks[' };
  }
}

/** @param {unknown} node @param {string | number} key @returns {unknown} */
function ownValue(node, key) {
  return node && typeof node === 'object' ? Object.getOwnPropertyDescriptor(node, key)?.value : undefined;
}

/** @param {Block} projected @param {Block} authored @param {string} path */
function slotLinkBlock(projected, authored, path) {
  /** @type {unknown} */ let view = projected;
  /** @type {unknown} */ let model = authored;
  let owner = authored;
  let insideSlot = false;
  let slotMap = false;
  let blockList = false;
  for (const [, name, bracket] of path.matchAll(PATH_MEMBER)) {
    const key = name ?? JSON.parse(bracket);
    const array = Array.isArray(view);
    if (!array) {
      insideSlot ||= slotMap;
      blockList = insideSlot && !slotMap && (key === 'blocks' || key === 'sections');
      slotMap = !slotMap && key === 'slots';
    }
    const child = ownValue(view, key);
    if (insideSlot && !slotMap && (isBlock(child) || (blockList && !Array.isArray(child)))) {
      if (!isBlock(child)) return;
      // Use the child's ID within its own collection so projection order can change.
      const match = array && Array.isArray(model)
        ? model.find((entry) => isBlock(entry) && entry.id === child.id)
        : ownValue(model, key);
      if (!isBlock(match) || match.id !== child.id) return;
      owner = model = match;
    } else {
      model = ownValue(model, key);
    }
    view = child;
  }
  return owner;
}

/** @param {ReturnType<typeof activeBlockList>} source @param {string} path @param {Map<string, Block>} selectable */
function linkBlock(source, path, selectable) {
  if (!source || !path.startsWith(source.prefix)) return;
  const match = /^(\d+)\]\.(.*)$/s.exec(path.slice(source.prefix.length));
  // Direct structural children are outside the active canvas selection.
  if (!match || /^(?:blocks|sections)\b/.test(match[2])) return;
  const block = source.blocks[Number(match[1])];
  if (!isBlock(block)) return;
  const authored = selectable.get(block.id);
  if (authored) return slotLinkBlock(block, authored, match[2]);
}

/** @param {ReturnType<typeof auditUniversalA11y>['issues'][number]} issue */
function accessibilityMessage({ code, message, blockId }) {
  switch (code) {
    case 'focus-trap': return `Provide a keyboard way to leave this ${blockId ? 'block' : 'view'}.`;
    case 'invalid-tab-index': return 'Use a whole number for tab order.';
    case 'invalid-heading-level': return 'Level must be 1 to 6.';
    case 'keyboard-unreachable': return 'Make this control reachable by keyboard.';
    case 'tab-order': return 'Make tab stops follow block reading order.';
    case 'binding-path': return 'Choose a valid field for this block.';
    case 'binding-field': return 'This block uses a missing field. Choose an existing field.';
    case 'binding-readonly': return 'Check whether people should be able to edit this field.';
    case 'binding-required': return 'Check whether people need to fill in this field.';
    case 'unlabelled-bound-input': return 'Give this form field a label.';
    default: return message;
  }
}

/** @param {string} message @param {Block | undefined} block @returns {Row} */
function findingRow(message, block) {
  if (!block) return { message };
  let label = blockLabel(block);
  if (label.length > MAX_LABEL_LENGTH) {
    const end = GRAPHEMES.segment(label).containing(MAX_LABEL_LENGTH - 1).index;
    label = `${label.slice(0, end).trimEnd()}…`;
  }
  return { message, id: block.id, label: `Select ${label}` };
}

/** @param {Document} doc @param {string} title @param {string} emptyText
 * @param {((blockId: string) => void) | undefined} onSelectBlock */
function createFindingsSection(doc, title, emptyText, onSelectBlock) {
  const section = doc.createElement('section');
  section.setAttribute('aria-label', title);
  const heading = doc.createElement('h2');
  heading.textContent = title;
  const empty = doc.createElement('p');
  empty.textContent = emptyText;
  const list = doc.createElement('ul');
  section.append(heading, empty, list);
  let rendered;

  /** @param {Row[] | null} rows */
  function sync(rows) {
    section.hidden = rows === null;
    const next = JSON.stringify(rows);
    if (rendered === next) return;
    rendered = next;
    empty.hidden = Boolean(rows?.length);
    list.hidden = !rows?.length;
    list.replaceChildren(...(rows ?? []).map(({ message, id, label }) => {
      const item = doc.createElement('li');
      const text = doc.createElement('span');
      text.textContent = message;
      item.append(text);
      if (onSelectBlock && id && label) {
        const button = createChromeButton(doc, label, () => onSelectBlock(id));
        button.setDisabled(false);
        item.append(button.host);
      }
      return item;
    }));
  }

  return { section, sync };
}

/**
 * Summarize the authored page and check the supplied surface tree when available.
 * @param {Document} doc
 * @param {{ onSelectBlock?: (blockId: string) => void }} [options]
 */
export function createHealthPanel(doc, { onSelectBlock } = {}) {
  const panel = doc.createElement('section');
  panel.dataset.slot = 'agility-health-panel';
  panel.setAttribute('aria-label', 'Page health');
  const summary = doc.createElement('p');
  summary.dataset.slot = 'agility-health-summary';
  summary.setAttribute('aria-live', 'polite');
  const accessibility = createFindingsSection(doc, 'Accessibility', 'No accessibility issues found.', onSelectBlock);
  const links = createFindingsSection(doc, 'Links', 'No link issues found.', onSelectBlock);
  panel.append(summary, accessibility.section, links.section);

  /** @param {HealthState | null} [state] */
  function sync(state) {
    const { doc: modelDoc, section, surface, tree } = state ?? {};
    const authored = asPage(modelDoc);
    const activeSection = asPage(section);
    const projection = asPage(tree);
    const page = authored ?? activeSection ?? projection;
    if (!page) {
      if (summary.textContent !== NO_PAGE) summary.textContent = NO_PAGE;
      accessibility.sync(null);
      links.sync(null);
      return;
    }

    const values = isRecord(modelDoc) ? modelDoc : page;
    const { schema: declaration } = values;
    const schema = isRecord(declaration) && Array.isArray(declaration.fields) ? {
      type: typeof declaration.type === 'string' ? declaration.type : '',
      fields: /** @type {Schema['fields']} */ (declaration.fields).filter(isRecord),
    } : undefined;
    const { web } = reportDocStats({ blocks: statsBlocks(blocksOf(page)) }, { doc: values, schema });
    const wordCount = `${web.words} ${web.words === 1 ? 'word' : 'words'}`;
    const blockCount = `${web.blocks} ${web.blocks === 1 ? 'block' : 'blocks'}`;
    const readingTime = web.words ? ` · ${Math.ceil(web.readingMinutes)} min read` : '';
    const text = `${wordCount}${readingTime} · ${blockCount}`;
    if (summary.textContent !== text) summary.textContent = text;

    const view = projection ?? page;
    const viewBlocks = blocksOf(view);
    const directBlocks = onSelectBlock && Array.isArray(activeSection?.blocks)
      ? activeSection.blocks.filter(isBlock) : [];
    const selectable = new Map(directBlocks.map((block) => [block.id, block]));
    const source = directBlocks.length ? activeBlockList(view, activeSection) : undefined;
    const directIds = new Set(source?.blocks.filter(isBlock).map(({ id }) => id));
    /** @type {Map<string, number>} */ const counts = new Map();
    if (source) countBlockIds(counts, viewBlocks);

    const legacySurface = isTier1Surface(surface) ? toLegacySurfaceId(surface) : 'web';
    const audit = auditUniversalA11y({ ...values, ...view, blocks: viewBlocks }, {
      surface: legacySurface, schema,
    });
    accessibility.sync(audit.issues.map((issue) => {
      // The audit reports IDs alone. A reused ID cannot identify the finding's occurrence.
      const id = issue.blockId;
      const block = directIds.has(id) && counts.get(id) === 1 ? selectable.get(id) : undefined;
      return findingRow(accessibilityMessage(issue), block);
    }));

    const graph = extractLinkGraph(view, { doc: values, schema });
    links.sync(validateLinkGraph(graph).map(({ code, message, path }) => findingRow(
      code === 'duplicate-anchor' ? 'Use a unique name for this anchor.' : `${message}.`,
      linkBlock(source, path, selectable),
    )));
  }

  sync();
  return { panel, sync };
}
