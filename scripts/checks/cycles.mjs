// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-app-modules.mjs
// Adapted: any import cycle fails, listing its files (the original counted them); the graph is lib/module-graph.mjs's.
// Among the .js/.mjs files of src/, scripts/, judge/ and feel/ (and the files they import), no static import cycle.
import { moduleGraph } from '../lib/module-graph.mjs';

/**
 * Strongly connected components of more than one file, or a file that imports itself (Tarjan), each sorted.
 * @param {Record<string, string[]>} edges @returns {string[][]}
 */
export function cyclesOf(edges) {
  let index = 0;
  const idx = new Map(), low = new Map(), on = new Set();
  /** @type {string[]} */
  const stack = [];
  /** @type {string[][]} */
  const found = [];
  const visit = (v) => {
    idx.set(v, index); low.set(v, index++); stack.push(v); on.add(v);
    for (const w of edges[v] ?? []) {
      if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const scc = [];
      let w;
      do { w = stack.pop(); on.delete(w); scc.push(w); } while (w !== v);
      if (scc.length > 1 || (edges[v] ?? []).includes(v)) found.push(scc.sort());
    }
  };
  for (const f of Object.keys(edges).sort()) if (!idx.has(f)) visit(f);
  return found;
}

export default {
  name: 'cycles',
  budgetMs: 10000,
  plantExpect: [/an import cycle among scripts\/a\.mjs, scripts\/b\.mjs$/],
  async run(root) {
    const g = await moduleGraph(root);
    if (g.error) return { inputs: 0, failures: [g.error] };
    const failures = cyclesOf(g.edges).map((c) => `an import cycle among ${c.join(', ')}`);
    return { inputs: Object.keys(g.edges).length, failures };
  },
};
