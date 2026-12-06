// Every ported file names its Fluid Editor source: a first-lines header "// Ported from fluid-editor@<sha> <path>",
// where the sha is fe/index.json's pinned sha and the path is one of its paths. NOTICE carries the one clause that
// covers every ported file, so a port never edits NOTICE (a lead-only file).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { files } from '../lib/files.mjs';

const CLAUSE = /Ported from Fluid Editor \(https:\/\/github\.com\/FRIKKern\/fluid-editor, Apache-2\.0\)/;
const HEADER = /^\/\/ Ported from fluid-editor@([0-9a-f]{7,40}) (\S+)/m;

export default {
  name: 'provenance',
  budgetMs: 5000,
  emptyOk: 'nothing is ported until fluid-editor carries its licence; the first port lands in a later PR',
  plantExpect: [/is not a path in fe\/index.json/, /but fe\/index.json is pinned at/, /a malformed port header/,
    /NOTICE has no Fluid Editor clause/],
  run(root) {
    const failures = [];
    const indexFile = join(root, 'fe/index.json');
    if (!existsSync(indexFile)) return { inputs: 0, failures: ['fe/index.json is missing'] };
    const index = JSON.parse(readFileSync(indexFile, 'utf8'));
    const paths = new Set(index.paths || []);
    if (!/^[0-9a-f]{40}$/.test(index.sha || '')) failures.push('fe/index.json has no full pinned sha');
    if (!paths.size) failures.push('fe/index.json lists no paths');
    const notice = existsSync(join(root, 'NOTICE')) ? readFileSync(join(root, 'NOTICE'), 'utf8') : '';
    let inputs = 0;
    for (const f of files(root).filter((x) => /\.(mjs|js)$/.test(x))) {
      const head = readFileSync(join(root, f), 'utf8').split('\n').slice(0, 5).join('\n');
      const m = head.match(HEADER);
      if (!m) {
        if (/^\/\/ Ported from/m.test(head)) { inputs++; failures.push(`${f}: a malformed port header (want "// Ported from fluid-editor@<sha> <path>")`); }
        continue;
      }
      inputs++;
      if (!index.sha?.startsWith(m[1])) failures.push(`${f}: ported from ${m[1]}, but fe/index.json is pinned at ${index.sha}`);
      if (!paths.has(m[2])) failures.push(`${f}: ${m[2]} is not a path in fe/index.json`);
    }
    if (inputs && !CLAUSE.test(notice)) failures.push('NOTICE has no Fluid Editor clause covering ported files');
    return { inputs, failures };
  },
};
