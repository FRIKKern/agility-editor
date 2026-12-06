// Reads fe/coverage.json against fe/index.json and the repo's laws. One function, shared by the coverage check and
// the COVERAGE.md generator, so the page and the gate never disagree.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const STATES = ['covered', 'planned', 'out-of-scope', 'waiting-fe'];
// Fluid Editor's statuses: done-known-miss is done with a named, measured miss (its decision 0008).
const DONE = new Set(['done', 'done-known-miss']), PARTIAL = new Set(['partial']);
const MILESTONE = /^M[1-6]$/;

// What a coverage row may be covered by: a feel law, a judge law, or a check in scripts/checks/.
function lawIds(root) {
  const ids = new Set();
  const checks = join(root, 'scripts/checks');
  if (existsSync(checks)) for (const f of readdirSync(checks)) if (f.endsWith('.mjs')) ids.add(f.slice(0, -4));
  const feel = join(root, 'feel/laws.json');
  if (existsSync(feel)) for (const l of JSON.parse(readFileSync(feel, 'utf8'))) ids.add(l.id);
  const judge = join(root, 'judge/judge.mjs');
  if (existsSync(judge)) {
    const m = readFileSync(judge, 'utf8').match(/export const LAWS = \[([\s\S]*?)\]/);
    for (const id of m?.[1].match(/'([a-z-]+)'/g) ?? []) ids.add(id.slice(1, -1));
  }
  return ids;
}

/** @returns {{ rows: any[], items: any[], problems: string[] }} */
export function readCoverage(root) {
  const problems = [];
  const index = JSON.parse(readFileSync(join(root, 'fe/index.json'), 'utf8'));
  const file = join(root, 'fe/coverage.json');
  if (!existsSync(file)) {
    return { rows: [], items: index.items, problems: ['fe/coverage.json is missing'] };
  }
  const cov = JSON.parse(readFileSync(file, 'utf8'));
  const laws = lawIds(root);
  if (cov.fe_sha !== index.sha) {
    problems.push(`fe/coverage.json is for ${cov.fe_sha}, the index is pinned at ${index.sha}`);
  }
  const byId = new Map(index.items.map((i) => [i.id, i]));
  const seen = new Set();
  for (const r of cov.rows ?? []) {
    const item = byId.get(r.id);
    if (!item) { problems.push(`${r.id}: not an item in fe/index.json`); continue; }
    if (seen.has(r.id)) problems.push(`${r.id}: listed twice`);
    seen.add(r.id);
    if (!DONE.has(item.status) && !PARTIAL.has(item.status)) problems.push(`${r.id}: unknown status ${item.status}`);
    const done = DONE.has(item.status);
    if (!STATES.includes(r.state)) problems.push(`${r.id}: state ${r.state} is not one of ${STATES.join(', ')}`);
    if (!done && r.state !== 'waiting-fe') problems.push(`${r.id}: ${item.status} in Fluid Editor, so waiting-fe`);
    if (done && r.state === 'waiting-fe') problems.push(`${r.id}: ${item.status} in Fluid Editor, cannot wait for it`);
    if (r.state === 'covered') {
      if (!Array.isArray(r.by) || !r.by.length) problems.push(`${r.id}: covered by nothing`);
      for (const id of r.by ?? []) {
        const self = ['coverage', 'docs-gen'].includes(id);
        if (self) problems.push(`${r.id}: covered by ${id}, which only checks this map`);
        if (!laws.has(id)) problems.push(`${r.id}: covered by ${id}, which is not a law or check here`);
      }
    }
    if ((r.state === 'planned' || r.state === 'waiting-fe') && !MILESTONE.test(r.milestone ?? '')) {
      problems.push(`${r.id}: ${r.state} needs a milestone M1-M6`);
    }
    const named = typeof r.as === 'string' && r.as.length >= 5;
    if (r.state === 'planned' && !named) problems.push(`${r.id}: planned as what?`);
    if (r.state === 'out-of-scope' && !(typeof r.reason === 'string' && r.reason.length >= 20)) {
      problems.push(`${r.id}: out of scope needs a reason of 20 characters or more`);
    }
  }
  for (const i of index.items) if (!seen.has(i.id)) problems.push(`${i.id}: no coverage row`);
  return { rows: cov.rows ?? [], items: index.items, problems };
}
