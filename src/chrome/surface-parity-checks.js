import { auditTuiFocus } from '../core/tui-flow.js';
import { displayState } from '../model/bound-display.js';
import { tuiBands } from '../ops/tui-bands.js';
import { actionDestination } from '../ops/tui-destination.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { referenceFrame, webPlacementLoss } from '../ops/web-placement-loss.js';
import { inspectSection, own } from './mail-preview-view.js';
import { DEFAULT_TUI_COLS, project } from './tui-preview-panel.js';

/** @typedef {{ message: string, blockId?: string }} Difference */
/** @typedef {'matches' | 'differs' | 'unchecked' | 'failed'} ParityState */
/** @typedef {{ state: ParityState, differences: Difference[] }} Parity */

const ART = 'Drawn as block art, coarser than on Web.';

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

/**
 * The Email preview's own checkpoint findings: what the saved page loses or falls back on as an email.
 * @param {unknown} section @param {unknown} context @returns {Parity}
 */
function emailParity(section, context) {
  if (own(section, 'type') !== 'section') return UNCHECKED;
  const { findings } = inspectSection(section, context, directBlocks(section));
  return result(findings.map(({ message, blockId }) => (isId(blockId) ? { message, blockId } : { message })));
}

/**
 * The Terminal preview's own checks, at the preview width against the Web reference frame: text stand-ins,
 * placement stacked at this width, keyboard order, then the frame check. A word wrapped to fit is reflow, not a
 * difference.
 * @param {unknown} section @param {number} cols
 * @param {import('../model/bound-display.js').FieldTitles} fields
 * @param {ReadonlySet<string>} artIds @returns {Parity}
 */
function tuiParity(section, cols, fields, artIds) {
  const blocks = /** @type {any[]} */ (directBlocks(section).filter((block) => isId(own(block, 'id'))));
  if (!blocks.length) return UNCHECKED;
  const sectionId = own(section, 'id');
  const tree = { ...(/** @type {object} */ (section)), type: 'section', id: isId(sectionId) ? sectionId : '', blocks };
  const options = { cols, frame: referenceFrame(tree), readOnly: true };
  const { plan, panes, blocks: expected } = project(/** @type {any} */ (tree), options, undefined);
  // Blocks the frame draws side by side at this width keep Web's placement.
  const placementLoss = webPlacementLoss(tree, new Set(tuiBands(panes, cols).flatMap(({ columns }) => columns.flat())));
  /** @type {Difference[]} */
  const differences = [
    ...expected.filter(({ figure }) => figure).map(({ id }) => ({
      blockId: id, message: artIds.has(id) ? ART : 'Shown as a text stand-in.',
    })),
    ...(placementLoss ? [{ blockId: placementLoss.blockId, message: placementLoss.reason }] : []),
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
      blockId: id, message: `Does not fit at ${cols} columns.`,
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
 * Terminal previews already run, on the state they draw (`displayState`: a bound block as its no-value placeholder,
 * with a schema naming the bound fields). A check that throws marks its surface `failed`; this never throws.
 * @param {unknown} section @param {import('../model/bound-display.js').FieldTitles} [fields]
 */
export function createSurfaceParity(section, fields) {
  /** @type {ReturnType<typeof displayState> | undefined} */ let shown;
  /** @type {Parity | undefined} */ let email;
  /** @param {(section: unknown, context: unknown) => Parity} check @returns {Parity} */
  const run = (check) => {
    try {
      shown ??= displayState(/** @type {any} */ (section), fields);
      return check(shown.section, shown.context);
    } catch { return { state: 'failed', differences: [] }; }
  };
  // The display state and Email result belong to the snapshot. Terminal also needs the preview's width and art.
  return (cols = DEFAULT_TUI_COLS, /** @type {ReadonlySet<string>} */ artIds = new Set()) => {
    email ??= run(emailParity);
    const tui = run((section) => tuiParity(section, cols, fields, artIds));
    return { email, tui, doc: shown?.context.doc };
  };
}

/** @param {unknown} section @param {number} [cols] */
export function surfaceParity(section, cols) {
  const { email, tui } = createSurfaceParity(section)(cols);
  return { email, tui };
}

