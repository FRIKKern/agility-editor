// What the Terminal preview draws for a section and what its frame must show (the Terminal preview and the surface
// parity checks share it): the focus plan, the panes, and each block's expected label, heading level, detail,
// destination and list.
import { auditTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { canvasLabel } from '../model/block-name.js';
import { hasText } from '../model/block-words.js';
import { isImageBlock } from '../model/image-name.js';
import { paragraphRuns } from '../model/paragraph-runs.js';
import { emptyReaderBlock } from '../model/reader-words.js';
import { paneDetail, paneExpectation } from '../ops/tui-render.js';
import { transformWebToTui } from '../ops/tui-transform.js';

/** @typedef {Parameters<typeof planTuiFlow>[0]} WebSection */

/** @param {ReturnType<typeof transformWebToTui>['nodes'][number]} pane */
export function paneFocusName({ id, title, block, fallback }) {
  // A divider's rule is drawn, not said: the focus line names it as the canvas does.
  if (isImageBlock(block) || block.type === 'divider') return canvasLabel(block);
  return [title, block.label, block.name, fallback?.alt].find((word) => word !== id && hasText(word));
}

/** @param {WebSection} section @param {Parameters<typeof planTuiFlow>[1]} options @param {unknown} links */
export function project(section, options, links) {
  // A video is left out, as Email and /live leave it out: a terminal can't play it (tuiParity says so).
  const kept = section.blocks.filter((block) => block.type !== 'video' && !emptyReaderBlock(block));
  const shown = { ...section, blocks: kept };
  const plan = planTuiFlow(shown, options);
  const { nodes: panes } = transformWebToTui(shown, options);
  const byId = new Map(panes.map((pane) => [pane.id, pane]));
  const blocks = plan.readingOrder.map((id) => {
    const pane = byId.get(id), { block, fallback, title } = pane;
    // Check each link at its last run, independently of the detail rows the frame drew.
    const runs = block.type === 'paragraph' || block.type === 'rich-text'
      ? paragraphRuns(block.text ?? block.content, { readOnly: true }) : undefined;
    const detail = runs?.flatMap(({ href }, i) => href && href !== runs.at(i + 1)?.href ? [href] : [])
      ?? paneDetail(pane);
    // A callout's title and body and a quote's attribution are each required, so a pane that drops one differs.
    return { ...paneExpectation(pane, section.id), figure: fallback?.kind === 'media', detail,
      ...(typeof title === 'string' && { label: title }) };
  });
  return { plan, panes, blocks, byId, shown, sectionId: section.id, linkIssues: auditTuiFocus(plan, links).length };
}
