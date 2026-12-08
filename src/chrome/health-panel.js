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
const PATH_PART = /\.?([a-zA-Z_][\w-]*)|\[(?:(\d+)|("(?:[^"\\]|\\.)*"))\]/g;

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

/** @param {Map<string, Block>} index @param {unknown[]} blocks */
function indexBlocks(index, blocks) {
  for (const block of blocks) {
    if (!isBlock(block)) continue;
    index.set(block.id, block);
    if (Array.isArray(block.blocks)) indexBlocks(index, block.blocks);
  }
}

/** @param {unknown} value @param {string} key @returns {unknown} */
function own(value, key) {
  if (value !== null && typeof value === 'object') return Object.getOwnPropertyDescriptor(value, key)?.value;
}

// Inline links and slot content can belong to an authored block higher up the finding's path.
/** @param {Record} view @param {string} path @param {Map<string, Block>} blocks */
function linkBlock(view, path, blocks) {
  if (path.startsWith('doc.')) return;
  /** @type {unknown} */ let node = view;
  let block;
  for (const [, name, index, quoted] of path.matchAll(PATH_PART)) {
    const id = own(node, 'id');
    if (typeof id === 'string') block = blocks.get(id) ?? block;
    node = own(node, name ?? index ?? JSON.parse(quoted));
  }
  return block;
}

/** @param {ReturnType<typeof auditUniversalA11y>['issues'][number]} issue */
function accessibilityMessage({ code, message, blockId }) {
  switch (code) {
    case 'focus-trap': return `Provide a keyboard way to leave this ${blockId ? 'block' : 'view'}.`;
    case 'invalid-tab-index': return 'Use an integer tab index.';
    case 'keyboard-unreachable': return 'Make this control reachable by keyboard.';
    case 'tab-order': return 'Make tab stops follow block reading order.';
    default: return message;
  }
}

/** @param {string} message @param {Block | undefined} block @returns {Row} */
function findingRow(message, block) {
  return block ? { message, id: block.id, label: `Select ${blockLabel(block)}` } : { message };
}

/** @param {Document} doc @param {string} title @param {string} emptyText
 * @param {((blockId: string) => void) | undefined} onSelectBlock */
function createFindingsSection(doc, title, emptyText, onSelectBlock) {
  const section = doc.createElement('section');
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
      if (id && label) {
        const button = createChromeButton(doc, label, () => onSelectBlock?.(id));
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
  const links = createFindingsSection(doc, 'Links', 'All links look valid.', onSelectBlock);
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
    const text = `${wordCount} · ${Math.ceil(web.readingMinutes)} min read · ${blockCount}`;
    if (summary.textContent !== text) summary.textContent = text;

    /** @type {Map<string, Block>} */ const selectable = new Map();
    indexBlocks(selectable, blocksOf(authored));
    indexBlocks(selectable, blocksOf(activeSection));

    const view = projection ?? page;
    const legacySurface = isTier1Surface(surface) ? toLegacySurfaceId(surface) : 'web';
    const audit = auditUniversalA11y({ ...values, ...view, blocks: blocksOf(view) }, {
      surface: legacySurface, schema,
    });
    accessibility.sync(audit.issues.map((issue) =>
      findingRow(accessibilityMessage(issue), selectable.get(issue.blockId))));

    const graph = extractLinkGraph(view, { doc: values, schema });
    links.sync(validateLinkGraph(graph).map(({ code, message, path }) => findingRow(
      code === 'duplicate-anchor' ? 'Use a unique name for this anchor.' : `${message}.`,
      linkBlock(view, path, selectable),
    )));
  }

  sync();
  return { panel, sync };
}
