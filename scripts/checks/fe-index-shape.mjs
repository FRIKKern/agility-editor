// fe/index.json holds ids, not words: exactly the keys repo, sha, paths, items, traces, decisions and journeys; each
// item exactly { id, area, status }; every value in its expected shape. A title, a note or any other free-text field
// fails, so Fluid Editor's descriptions (which can repeat the studied product's labels) never come back.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PORTABLE, AREAS } from '../lib/fe-portable.mjs';

const KEYS = ['decisions', 'items', 'journeys', 'paths', 'repo', 'sha', 'traces'];
const ITEM = ['area', 'id', 'status'];
const SHAPES = {
  paths: /^(?:app\/src|scripts)\/[\w./-]+\.m?js$/, traces: /^T\d{4}$/, decisions: /^\d{4}$/, journeys: /^J\d{2}$/,
};
const same = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);

export default {
  name: 'fe-index-shape',
  budgetMs: 2000,
  plantExpect: [/^fe\/index.json has keys/, /item B1 has keys/, /item C1: area/, /item D1: status/, /traces: not an id/,
    /paths: not one of the portable files/, /not written as fe-index writes it/],
  run(root) {
    const file = join(root, 'fe/index.json');
    if (!existsSync(file)) return { inputs: 0, failures: [] };
    const text = readFileSync(file, 'utf8');
    const index = JSON.parse(text);
    const failures = [];
    // The text must be exactly what fe-index.mjs writes, so a duplicated key cannot hide words the parser drops.
    const exact = text === JSON.stringify(index, null, 1) + '\n';
    if (!exact) failures.push('fe/index.json is not written as fe-index writes it');
    for (const p of index.paths ?? []) {
      if (!PORTABLE.has(p)) failures.push(`paths: not one of the portable files: ${p}`);
    }
    const keys = Object.keys(index).sort();
    if (!same(keys, KEYS)) failures.push(`fe/index.json has keys ${keys.join(', ')}; want ${KEYS.join(', ')}`);
    if (index.repo !== 'FRIKKern/fluid-editor') failures.push('repo: not FRIKKern/fluid-editor');
    if (!/^[0-9a-f]{40}$/.test(index.sha ?? '')) failures.push('sha: not a full commit sha');
    for (const [k, re] of Object.entries(SHAPES)) {
      for (const v of index[k] ?? []) {
        if (typeof v !== 'string' || !re.test(v)) failures.push(`${k}: not an id or path: ${v}`);
      }
    }
    const ids = (index.items ?? []).map((it) => it.id);
    for (const id of new Set(ids.filter((x, k) => ids.indexOf(x) !== k))) failures.push(`item ${id} is listed twice`);
    for (const it of index.items ?? []) {
      const ik = Object.keys(it).sort();
      if (!same(ik, ITEM)) failures.push(`item ${it.id} has keys ${ik.join(', ')}; want ${ITEM.join(', ')}`);
      if (!/^[A-Z]\d{1,2}$/.test(it.id ?? '')) failures.push(`item ${it.id}: id is not an item id`);
      if (!AREAS.has(it.area)) failures.push(`item ${it.id}: area ${JSON.stringify(it.area)} is not a known area`);
      const known = ['done', 'done-known-miss', 'partial'].includes(it.status);
      if (!known) failures.push(`item ${it.id}: status ${it.status}`);
    }
    return { inputs: (index.items ?? []).length, failures };
  },
};
