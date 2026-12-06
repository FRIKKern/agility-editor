// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-app-modules.mjs
// Adapted: src/, scripts/, judge/ and feel/ instead of app pages, nothing runs, and ratchet.json's import ceiling.
// Every .js/.mjs file there parses as an ES module, and each relative import names a file that is there and exports
// every name asked of it (package and node: imports are not followed). No file imports more distinct modules than
// ratchet.json's `imports`. The parsing runs in a child Node under --experimental-vm-modules (lib/module-graph.mjs).
import { ratchet } from '../lib/ratchet.mjs';
import { moduleGraph } from '../lib/module-graph.mjs';

export default {
  name: 'modules',
  budgetMs: 10000,
  plantExpect: [/does not parse/, /does not provide an export named/, /is not there/, /imports \d+ modules, over \d+/],
  async run(root) {
    const r = ratchet(root);
    if (!r) return { inputs: 0, failures: ['ratchet.json is missing'] };
    const g = await moduleGraph(root);
    const failures = g.error ? [g.error] : [...g.failures];
    if (!(r.imports > 0)) failures.push('ratchet.json has no imports ceiling');
    for (const [f, n] of Object.entries(g.imports))
      if (n > r.imports) failures.push(`${f}: imports ${n} modules, over ${r.imports}`);
    return { inputs: g.files.length, failures };
  },
};
