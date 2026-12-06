// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/lib/trace.mjs
// Adapted: only diffStates, the end-state comparison (the recorder's trace validation stays in Fluid Editor); the
// last two messages say "replayed section" and "the replay" instead of naming Fluid Editor's trace.
//
// The end-state comparison for a replayed gesture: the same rows, the same blocks, and the same area and z for every
// block. A block only `got` has is a diff too: a gesture that leaves a stray copy is not the wanted end state. So is a
// stray copy that kept its id (the reader names each repeated id in got.dupes), a block in another section (got.others,
// as section/block) and another section that should not be loaded (got.sections).
/**
 * @param {{ rows: number, blocks: Record<string, { area: number[], z: number }> }} want
 * @param {{ rows: number, blocks: Record<string, { area: number[], z: number }>, dupes?: string[],
 *   others?: string[], sections?: string[] }} got
 * @returns {string[]} one line per difference; [] when the states agree
 */
export function diffStates(want, got) {
  const out = [];
  if (want.rows !== got.rows) out.push(`rows: want ${want.rows}, got ${got.rows}`);
  for (const [id, w] of Object.entries(want.blocks)) {
    const g = got.blocks[id];
    if (!g) out.push(`${id}: missing`);
    else {
      const wa = w.area.join('/'), ga = g.area.join('/');
      if (wa !== ga) out.push(`${id}: area want ${wa}, got ${ga}`);
      if (w.z !== g.z) out.push(`${id}: z want ${w.z}, got ${g.z}`);
    }
  }
  for (const id of Object.keys(got.blocks)) if (!want.blocks[id]) out.push(`${id}: extra, not in the wanted state`);
  for (const id of new Set(got.dupes || [])) out.push(`${id}: more than one block has this id`);
  for (const id of got.others || []) out.push(`${id}: a block outside the replayed section`);
  for (const id of got.sections || []) out.push(`${id}: a section the replay does not load`);
  return out;
}
