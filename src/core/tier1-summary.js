// The plain-text summary of a Tier 1 report, beside page code that may replace an Array, String or RegExp member:
// each of the report's objects is read once as own data (tier1-report-read.js), and no built-in is looked up live.
import { append, itemAt, oneCall, oneLine, readList, readOwn, text } from './tier1-report-read.js';

/** @typedef {import('./tier1-report.js').Summary} Summary */

// Our own keys, with no prototype: a surface the caller names never reaches Object.prototype.
const TITLES = { __proto__: null, web: 'Web', email: 'Email', tui: 'TUI' };
const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);

/** A surface's title, for an id that is one; anything else has none. @param {unknown} id */
const title = (id) => typeof id === 'string' ? TITLES[id] : undefined;

/** Format a report for plain-text output, each of its objects read once as own data. @param {Summary} report */
export function formatTier1Summary(report) {
  return oneCall(() => summary(report));
}

/** @param {Summary} report */
function summary(report) {
  const r = readOwn(report).data, stage1 = readOwn(r.stage1).data, stage2 = readOwn(r.stage2).data;
  const surfaces = readOwn(r.surfaces).data, fallbacks = readList(stage2.fallbackSurfaces);
  let fallback = '';
  for (let i = 0; fallbacks && i < fallbacks.length; i++) {
    fallback += `${i ? ', ' : ''}${title(itemAt(fallbacks, i)) ?? ''}`;
  }
  /** @type {string[]} */ const lines = [
    `Tier 1 ${r.ready ? 'READY' : 'BLOCKED'} (revision ${text(r.revision ?? 'missing')})`,
    `Stage 1 Safe Checkpoint - ${stage1.ready ? 'ready' : 'blocked'}`,
    `Stage 2 Visual Taste - ${text(stage2.status)}${fallback ? ` (Stage 1 fallback for ${fallback})` : ''}`,
  ];
  for (let i = 0; i < SURFACES.length; i++) {
    const id = SURFACES[i], { selectedStage, stage2: overlay } = readOwn(surfaces[id]).data;
    const selected = selectedStage === 'stage2' ? 'Stage 2' : selectedStage === 'stage1' ? 'Stage 1' : 'blocked';
    append(lines, `${TITLES[id]} - ${selected}${id === 'web' ? '' : ` (taste ${text(readOwn(overlay).data.status)})`}`);
  }
  for (let k = 0; k < 2; k++) {
    const label = k === 0 ? 'Blocker' : 'Warning', issues = readList(k === 0 ? r.blockers : r.warnings);
    for (let i = 0; issues && i < issues.length; i++) {
      const { surface, stage, code, message, path, blockId, client } = readOwn(itemAt(issues, i)).data;
      const parts = [surface ? title(surface) : 'Tier 1', stage === 'stage1' ? 'Stage 1' : 'Stage 2', client,
        path ?? blockId];
      let context = '';
      for (let j = 0; j < parts.length; j++) if (parts[j]) context += `${context ? ', ' : ''}${text(parts[j])}`;
      append(lines, `${label} [${context}] ${text(code)} - ${text(message)}`);
    }
  }
  // Evidence can contain caller-supplied identifiers and text. Keep it on one line without terminal controls.
  let out = '';
  for (let i = 0; i < lines.length; i++) out += `${i ? '\n' : ''}${oneLine(lines[i])}`;
  return out;
}
