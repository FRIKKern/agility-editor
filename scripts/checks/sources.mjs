// Every feel law names where it comes from: `agility` (this repo's own law) or `FE:<id>`, a Fluid Editor item,
// trace, decision or journey id that is in fe/index.json at its pinned sha. A law with no source, or a source the
// index does not hold, fails. (Journeys join this check when docs/JOURNEYS.md lands.)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export default {
  name: 'sources',
  budgetMs: 2000,
  plantExpect: [/has no source/, /is not in fe\/index.json/],
  run(root) {
    const lawsFile = join(root, 'feel/laws.json');
    if (!existsSync(lawsFile)) return { inputs: 0, failures: [] };
    const laws = JSON.parse(readFileSync(lawsFile, 'utf8'));
    const index = JSON.parse(readFileSync(join(root, 'fe/index.json'), 'utf8'));
    const ids = new Set([...index.items.map((i) => i.id), ...index.traces, ...index.decisions, ...index.journeys]);
    const failures = [];
    for (const law of laws) {
      const s = law.source;
      if (!s) failures.push(`${law.id}: has no source`);
      else if (typeof s !== 'string') failures.push(`${law.id}: its source is not a string`);
      else if (s !== 'agility' && !(s.startsWith('FE:') && ids.has(s.slice(3))))
        failures.push(`${law.id}: ${s} is not in fe/index.json`);
    }
    return { inputs: laws.length, failures };
  },
};
