// What the Terminal preview draws for a section and what its frame must show (the Terminal preview and the surface
// parity checks share it): the focus plan, the panes, and each block's expected label, detail, destination and list.
import { auditTuiFocus, planTuiFlow } from '../core/tui-flow.js';
import { paneDestination } from '../ops/tui-destination.js';
import { paneDetail, paneList } from '../ops/tui-render.js';
import { transformWebToTui } from '../ops/tui-transform.js';

/** @typedef {Parameters<typeof planTuiFlow>[0]} WebSection */

/** @param {WebSection} section @param {Parameters<typeof planTuiFlow>[1]} options @param {unknown} links */
export function project(section, options, links) {
  const plan = planTuiFlow(section, options);
  const { nodes: panes } = transformWebToTui(section, options);
  const byId = new Map(panes.map((pane) => [pane.id, pane]));
  const blocks = plan.readingOrder.map((id) => {
    const pane = byId.get(id), { type, fieldKey, fallback, title } = pane;
    // A callout's title and body and a quote's attribution are each required, so a pane that drops one differs.
    return { id, type, fieldKey, figure: fallback?.kind === 'media', detail: paneDetail(pane),
      destination: paneDestination(pane, section.id), list: paneList(pane),
      ...(typeof title === 'string' && { label: title }) };
  });
  return { plan, panes, blocks, byId, sectionId: section.id, linkIssues: auditTuiFocus(plan, links).length };
}
