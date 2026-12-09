import { auditTuiFocus } from '../core/tui-flow.js';
import { displayState } from '../model/bound-display.js';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { webPlacementLoss } from '../ops/web-placement-loss.js';
import { inspectSection, own } from './mail-preview-view.js';
import { DEFAULT_TUI_COLS, project } from './tui-preview-panel.js';

/** @typedef {{ message: string, blockId?: string }} Difference */
/** @typedef {'matches' | 'differs' | 'unchecked' | 'failed'} ParityState */
/** @typedef {{ state: ParityState, differences: Difference[] }} Parity */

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
 * The Web frame the Terminal is compared with: a placed layout's reference frame (`ref: true`), which is the frame
 * transformWebToTui projects when none is requested. A page without a placed layout is compared in block order.
 * @param {unknown} section @returns {string | undefined}
 */
export function referenceFrame(section) {
  const layout = own(section, 'layout');
  const frames = own(layout, 'mode') === 'place' ? own(layout, 'frames') : undefined;
  return frames && typeof frames === 'object'
    ? Object.keys(frames).find((name) => own(own(frames, name), 'ref') === true) : undefined;
}

/** First Web block with a neighbor on a shared row in a separate column range.
 * @param {unknown} layout @param {string | null} frame @param {{ id: string }[]} blocks
 */
function firstSideBySideBlock(layout, frame, blocks) {
  if (frame === null) return undefined;
  const web = own(own(layout, 'frames'), frame);
  const places = own(web, 'places');
  const cols = own(web, 'cols');
  const placed = blocks.flatMap(({ id }) => {
    const area = own(own(places, id), 'area');
    if (!Array.isArray(area) || area.length !== 4 ||
      !area.every((line) => Number.isSafeInteger(line) && line >= 1)) return [];
    const [top, left, bottom, right] = area;
    return top < bottom && left < right && right <= cols + 1 ? [{ id, top, left, bottom, right }] : [];
  });
  placed.sort((a, b) => a.top - b.top || a.left - b.left);
  return placed.find((a) => placed.some((b) => a.top < b.bottom && b.top < a.bottom &&
    (a.right <= b.left || b.right <= a.left)))?.id;
}

/**
 * The Terminal preview's own checks, at the preview width against the Web reference frame: text stand-ins,
 * stacked placement, keyboard order, then the frame check. A word wrapped to fit is reflow, not a difference.
 * @param {unknown} section @param {number} cols @returns {Parity}
 */
function tuiParity(section, cols) {
  const blocks = /** @type {any[]} */ (directBlocks(section).filter((block) => isId(own(block, 'id'))));
  if (!blocks.length) return UNCHECKED;
  const sectionId = own(section, 'id');
  const tree = { ...(/** @type {object} */ (section)), type: 'section', id: isId(sectionId) ? sectionId : '', blocks };
  const options = { cols, frame: referenceFrame(tree), readOnly: true };
  const { plan, panes, blocks: expected } = project(/** @type {any} */ (tree), options, undefined);
  const layout = own(tree, 'layout');
  const stackedBlock = firstSideBySideBlock(layout, plan.frame, blocks);
  const placementLoss = webPlacementLoss(layout);
  /** @type {Difference[]} */
  const differences = [
    // An image, video or embed cannot be drawn in a terminal; the preview shows its text in its place.
    ...expected.filter(({ figure }) => figure).map(({ id }) => ({ blockId: id, message: 'Shown as a text stand-in.' })),
    ...(stackedBlock && placementLoss ? [{ blockId: stackedBlock, message: placementLoss.reason }] : []),
    ...auditTuiFocus(plan).map(({ blockId, message }) => ({ blockId, message })),
  ];
  const focusId = plan.focusOrder[0];
  let frame;
  try {
    frame = renderTuiFrame(panes, { cols, focusId });
  } catch {
    // The frame refuses a whole page when one pane cannot fit; draw each pane alone to name the blocks.
    const unfit = panes.filter((pane) => {
      try { renderTuiFrame([pane], { cols, focusId: pane.id }); return false; } catch { return true; }
    });
    differences.push(...unfit.map(({ id }) => ({
      blockId: id, message: `Does not fit at ${cols} columns.`,
    })));
    if (!unfit.length) differences.push({ message: 'Could not draw the terminal frame.' });
    return result(differences);
  }
  const ids = new Set(panes.map(({ id }) => id));
  for (const { path, message } of validateTuiFrame(frame, cols, { blocks: expected, focusId })) {
    differences.push(ids.has(path) ? { blockId: path, message } : { message });
  }
  return result(differences);
}

/**
 * Whether a saved section translates 1:1 to each Tier 1 surface beside Web, read from the checks the Email and
 * Terminal previews already run, on the state they draw (`displayState`: a bound block as its no-value placeholder,
 * with a schema naming the bound fields). A check that throws marks its surface `failed`; this never throws.
 * @param {unknown} section
 */
export function createSurfaceParity(section) {
  /** @type {ReturnType<typeof displayState> | undefined} */ let shown;
  /** @type {Parity | undefined} */ let email;
  /** @param {(section: unknown, context: unknown) => Parity} check @returns {Parity} */
  const run = (check) => {
    try {
      shown ??= displayState(/** @type {any} */ (section));
      return check(shown.section, shown.context);
    } catch { return { state: 'failed', differences: [] }; }
  };
  // The display state and Email result belong to the saved snapshot. Only Terminal depends on the width.
  return (cols = DEFAULT_TUI_COLS) => {
    email ??= run(emailParity);
    return { email, tui: run((shown) => tuiParity(shown, cols)) };
  };
}

/** @param {unknown} section @param {number} [cols] */
export function surfaceParity(section, cols) {
  return createSurfaceParity(section)(cols);
}

