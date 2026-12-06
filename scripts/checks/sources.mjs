// Every feel law and every journey names where it comes from: `agility` (this repo's own) or `FE:<id>`, a Fluid
// Editor id that is in fe/index.json at its pinned sha. Laws are read from feel/laws.json (any indexed id); journeys
// from docs/JOURNEYS.md, each `## <id>: ...` heading with its `Source:` line (the FE id must be an indexed journey).
// A law or journey with no source, or a source the index does not hold, fails.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const HEADING = /^## ([A-Z]+\d+):/;
const SOURCE = /^Source:\s*(\S*)/;

/** Each journey heading in the text with the first word of its `Source:` line ('' when it has none). */
function journeys(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const h = HEADING.exec(line);
    if (h) out.push({ id: h[1], source: '' });
    else if (line.startsWith('## ')) out.push(null);
    const s = SOURCE.exec(line);
    const last = out[out.length - 1];
    if (s && last && !last.source) last.source = s[1];
  }
  return out.filter(Boolean);
}

export default {
  name: 'sources',
  budgetMs: 2000,
  plantExpect: [
    /has no source/,
    /is not in fe\/index.json/,
    /JOURNEYS\.md \S+: has no source/,
    /JOURNEYS\.md \S+: FE:\S+ is not in fe\/index.json journeys/,
  ],
  run(root) {
    const lawsFile = join(root, 'feel/laws.json');
    const journeysFile = join(root, 'docs/JOURNEYS.md');
    if (!existsSync(lawsFile) && !existsSync(journeysFile)) return { inputs: 0, failures: [] };
    const index = JSON.parse(readFileSync(join(root, 'fe/index.json'), 'utf8'));
    const ids = new Set([...index.items.map((i) => i.id), ...index.traces, ...index.decisions, ...index.journeys]);
    const failures = [];
    let inputs = 0;
    if (existsSync(lawsFile)) {
      const laws = JSON.parse(readFileSync(lawsFile, 'utf8'));
      inputs += laws.length;
      for (const law of laws) {
        const s = law.source;
        if (!s) failures.push(`${law.id}: has no source`);
        else if (typeof s !== 'string') failures.push(`${law.id}: its source is not a string`);
        else if (s !== 'agility' && !(s.startsWith('FE:') && ids.has(s.slice(3))))
          failures.push(`${law.id}: ${s} is not in fe/index.json`);
      }
    }
    if (existsSync(journeysFile)) {
      const found = journeys(readFileSync(journeysFile, 'utf8'));
      if (!found.length) failures.push('docs/JOURNEYS.md: no journey heading (## <id>: ...) found');
      inputs += found.length;
      const indexed = new Set(index.journeys);
      for (const { id, source: s } of found) {
        if (!s) failures.push(`docs/JOURNEYS.md ${id}: has no source`);
        else if (s !== 'agility' && !(s.startsWith('FE:') && indexed.has(s.slice(3))))
          failures.push(`docs/JOURNEYS.md ${id}: ${s} is not in fe/index.json journeys`);
      }
    }
    return { inputs, failures };
  },
};
