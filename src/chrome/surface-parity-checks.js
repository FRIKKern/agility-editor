import { starterNotes, starterText } from '../core/starter-words.js';
import { auditTuiFocus } from '../core/tui-flow.js';
import { readerState } from '../model/bound-display.js';
import { deadAnchorLinks } from '../model/heading-anchor.js';
import { refusedImagesIn } from '../model/refused-image.js';
import { tuiBands } from '../ops/tui-bands.js';
import { actionDestination } from '../ops/tui-destination.js';
import { FORM_DIFFERENCE } from '../ops/tui-form.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { referenceFrame, webStackGroups } from '../ops/web-placement-loss.js';
import { inspectSection, own } from './mail-preview-view.js';
import { DEFAULT_TUI_COLS, project } from './tui-preview-panel.js';

/** `groups`: the blocks a page-wide difference is about, by id, in groups; the row names them (surface-parity.js). */
/** @typedef {{ message: string, blockId?: string, fix?: string, fieldIndex?: number, groups?: string[][] }}
 *   Difference */
/** @typedef {'matches' | 'differs' | 'unchecked' | 'failed'} ParityState */
/** `blocked`: Email could not be built at all, so its differences say what to fix first. */
/** @typedef {{ state: ParityState, differences: Difference[], blocked?: true }} Parity */
/** @typedef {import('../model/bound-display.js').ReaderGap} ReaderGap */

const ART = 'Drawn as block art, coarser than on Web.';
/** One note for the page, before the groups of blocks it names. */
export const STACKED = 'Web places these side by side; here they stack in one column:';

/** @param {unknown} value @returns {value is string} */
export const isId = (value) => typeof value === 'string' && value.trim().length > 0;

/** @param {unknown} section @returns {unknown[]} */
export function directBlocks(section) {
  const blocks = own(section, 'blocks');
  return Array.isArray(blocks) ? Array.from({ length: blocks.length }, (_, i) => own(blocks, i)) : [];
}

/** @param {Difference[]} differences @returns {Parity} */
const result = (differences) => ({ state: differences.length ? 'differs' : 'matches', differences });

/** @type {Parity} */
export const UNCHECKED = Object.freeze({ state: 'unchecked', differences: [] });

/** What readers miss, first in each surface's differences. @param {ReaderGap[]} gaps @returns {Difference[]} */
const missed = (gaps) => gaps.map(({ blockId, message, kind }) => {
  const fix = kind === 'empty-binding' ? 'binding' : kind === 'action-url' ? 'href' : '';
  return { blockId, message, ...(fix && { fix }) };
});

/**
 * The Email preview's own checkpoint findings: what the saved page loses or falls back on as an email, after the
 * blocks readers miss.
 * @param {unknown} section @param {unknown} context @param {ReaderGap[]} gaps @returns {Parity}
 */
function emailParity(section, context, gaps) {
  if (own(section, 'type') !== 'section') return gaps.length ? result(missed(gaps)) : UNCHECKED;
  const blocks = directBlocks(section);
  const { html, findings, omittedAll } = inspectSection(section, context, blocks, gaps);
  const checked = findings.slice(gaps.length).map(({ message, blockId, fix }) =>
    isId(blockId) ? { message, blockId, ...(fix && { fix }) } : { message });
  const parity = result([...missed(gaps), ...checked]);
  return html || omittedAll || !blocks.length || !findings.length ? parity : { ...parity, blocked: true };
}

/**
 * The Terminal preview's own checks, at the preview width against the Web reference frame: text stand-ins,
 * placement stacked at this width, keyboard order, then the frame check. A word wrapped to fit is reflow, not a
 * difference.
 * @param {unknown} section @param {number} cols
 * @param {import('../model/bound-display.js').FieldTitles} fields
 * @param {ReadonlySet<string>} artIds @param {ReaderGap[]} gaps @returns {Parity}
 */
function tuiParity(section, cols, fields, artIds, gaps) {
  const blocks = /** @type {any[]} */ (directBlocks(section).filter((block) => isId(own(block, 'id'))));
  if (!blocks.length) return gaps.length ? result(missed(gaps)) : UNCHECKED;
  const sectionId = own(section, 'id');
  const tree = { ...(/** @type {object} */ (section)), type: 'section', id: isId(sectionId) ? sectionId : '', blocks };
  const options = { cols, frame: referenceFrame(tree), readOnly: true };
  const { plan, panes, blocks: expected, shown } = project(/** @type {any} */ (tree), options, undefined);
  // Blocks the frame draws side by side at this width keep Web's placement.
  const columnIds = tuiBands(panes, cols).flatMap(({ columns }) => columns.flat());
  const groups = webStackGroups(shown, new Set(columnIds));
  /** @type {Difference[]} */
  const differences = [
    ...missed(gaps),
    ...shown.blocks.filter(({ type }) => type === 'form').map(({ id }) => ({ blockId: id, message: FORM_DIFFERENCE })),
    // Show leads to Link URL, as Email's own difference for the same link does.
    ...deadAnchorLinks(blocks, sectionId).map(({ blockId, message }) => ({ blockId, message, fix: 'href' })),
    ...expected.filter(({ figure }) => figure).map(({ id }) => ({
      blockId: id, message: artIds.has(id) ? ART : 'Shown as a text stand-in.',
    })),
    ...(groups.length ? [{ message: STACKED, groups }] : []),
    ...auditTuiFocus(plan).map(({ blockId, message }) => ({ blockId, message })),
  ];
  const focusId = plan.focusOrder[0];
  let frame;
  try {
    frame = renderTuiFrame(panes, { cols, focusId, sectionId: tree.id, fields });
  } catch {
    // The frame refuses a whole page when one pane cannot fit; draw each pane alone to name the blocks.
    const unfit = panes.filter((pane) => {
      try {
        renderTuiFrame([pane], { cols, focusId: pane.id, fields, sectionId: tree.id });
        return false;
      } catch { return true; }
    });
    differences.push(...unfit.map(({ id }) => ({
      blockId: id, message: `Does not fit at ${cols} characters.`,
    })));
    if (!unfit.length) differences.push({ message: 'Could not draw the terminal frame.' });
    return result(differences);
  }
  const ids = new Set(panes.map(({ id }) => id));
  const destinations = new Map(blocks.map((block) => [block.id, actionDestination(block, tree.id)]));
  const spec = expected.map((block) => ({ ...block, destination: destinations.get(block.id) }));
  for (const { code, path, message: finding } of validateTuiFrame(frame, cols, { blocks: spec, focusId, fields })) {
    const message = code === 'destination' ? "Terminal can't safely show this link's destination." : finding;
    differences.push(ids.has(path) ? { blockId: path, message } : { message });
  }
  return result(differences);
}

/**
 * Whether a saved section translates 1:1 to each Tier 1 surface beside Web, read from the checks the Email and
 * Terminal previews already run, on the state they draw (`readerState`: without the blocks readers miss, which
 * each surface lists first, and with a schema naming the bound fields). A check that throws marks its surface
 * `failed`; this never throws.
 * @param {unknown} section @param {import('../model/bound-display.js').FieldTitles} [fields]
 */
export function createSurfaceParity(section, fields) {
  /** @type {ReturnType<typeof readerState> | undefined} */ let shown;
  /** @type {Parity | undefined} */ let email;
  /** @param {(section: unknown, context: unknown, gaps: ReaderGap[]) => Parity} check @returns {Parity} */
  const run = (check) => {
    try {
      shown ??= readerState(/** @type {any} */ (section), fields);
      return check(shown.section, shown.context, shown.gaps);
    } catch { return { state: 'failed', differences: [] }; }
  };
  // The reader state and Email result belong to the snapshot. Terminal also needs the preview's width and art.
  return (cols = DEFAULT_TUI_COLS, /** @type {ReadonlySet<string>} */ artIds = new Set()) => {
    email ??= run(emailParity);
    const tui = run((section, _, gaps) => tuiParity(section, cols, fields, artIds, gaps));
    const blocks = directBlocks(shown?.section);
    const starters = starterNotes(blocks, shown?.context.doc, fields);
    const words = starters.filter((note) => note.words).map(({ blockId, fix, fieldIndex }) => ({
      blockId, message: 'Still uses starter words.', ...(fix && { fix }),
      ...(fieldIndex !== undefined && { fieldIndex }),
    }));
    const withWords = (/** @type {Parity} */ parity) =>
      words.length && parity.state !== 'failed' ? { ...parity, ...result([...parity.differences, ...words]) } : parity;
    const deadLinks = deadLinksIn(blocks, own(shown?.section, 'id'));
    const doc = shown?.context.doc;
    const refusedImages = refusedImagesIn(blocks);
    return { email: withWords(email), tui: withWords(tui), doc, gaps: shown?.gaps ?? [], starters, deadLinks,
      refusedImages };
  };
}

/** The page's links to a missing link target, named as the Web proof names a block. Never throws.
 * @param {unknown[]} blocks @param {unknown} sectionId @returns {string[]} */
function deadLinksIn(blocks, sectionId) {
  try {
    return deadAnchorLinks(/** @type {any[]} */ (blocks), sectionId).map(({ message }) => `Action ${message}`);
  } catch { return []; }
}

/** @param {Parity} parity @param {string} where */
export function shortCopy({ state, differences: { length }, blocked }, where) {
  if (blocked) return 'can’t be built until the issues are fixed';
  if (state === 'differs') return `${length} ${length === 1 ? 'difference' : 'differences'}${where}`;
  return { matches: `no differences found${where}`, unchecked: 'not checked yet', failed: 'could not check' }[state];
}

/**
 * The Web proof's note on the other surfaces: what readers miss, then the blocks still carrying a template's starter
 * words or link (a sentence each, past three one for all), the links to a missing link target and the images whose
 * address the web page refuses, then which previews differ or can't be built. Each count is the one the preview and
 * the Proof headline give, those items included.
 * @param {{ email: Parity, tui: Parity, gaps?: ReaderGap[], starters?: ReturnType<typeof starterNotes>,
 *   deadLinks?: string[], refusedImages?: ReturnType<typeof refusedImagesIn> }} parity
 * @param {number} cols
 */
export function proofNoteText(parity, cols) {
  const names = /** @type {const} */ ([['email', 'Email', ''], ['tui', 'Terminal', ` at ${cols} characters`]]);
  const missing = (parity.gaps ?? []).map(({ alone }) => alone);
  const shown = names.filter(([key]) => parity[key].blocked || parity[key].state === 'differs');
  const findings = shown.map(([key, name, where]) =>
    `${name} ${parity[key].blocked ? '' : 'shows '}${shortCopy(parity[key], where)}`);
  const previews = `${shown.map(([, name]) => name).join(' and ')} preview${shown.length === 1 ? '' : 's'}`;
  const note = findings.length && `${findings.join(' and ')}.\nThis doesn’t block publishing. See the ${previews}.`;
  const refused = (parity.refusedImages ?? []).map(({ message }) => message);
  return [...missing, starterText(parity.starters ?? []), ...parity.deadLinks ?? [], ...refused, note]
    .filter(Boolean).join('\n');
}

/** @param {unknown} section @param {number} [cols] */
export function surfaceParity(section, cols) {
  const { email, tui } = createSurfaceParity(section)(cols);
  return { email, tui };
}

