// CI stays safe and complete. Each workflow is parsed with scripts/lib/yaml-subset.mjs, which accepts one plain YAML
// style and refuses everything else (flow mappings, escapes, quoted keys, anchors, folded scalars), so no spelling
// can hide a key. Then, on the parsed tree:
//   triggers only pull_request, push, workflow_call or workflow_dispatch, with no paths filter;
//   a top-level permissions block with read or none only (a job may add only the reads and writes allowed below);
//   every job runs on ubuntu-24.04 (a GitHub-hosted image) with its own timeout-minutes, or calls a local workflow;
//   every outside action is pinned by a full commit sha;
//   a ${{ }} expression in a run script or a `with:` value may only read inputs.<name> or matrix.<name>.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '../lib/yaml-subset.mjs';

const TRIGGERS = new Set(['pull_request', 'push', 'workflow_call', 'workflow_dispatch']);
const RUNNERS = new Set(['ubuntu-24.04']);
const JOB_PERMS = {
  contents: ['read'], actions: ['read'], 'pull-requests': ['read'],
  pages: ['write'], 'id-token': ['write'],
};
const SAFE_EXPR = /^\s*(inputs|matrix)\.[A-Za-z_][\w-]*\s*$/;

function exprs(text, where, out) {
  for (const m of String(text).matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
    if (SAFE_EXPR.test(m[1])) continue;
    out.push(`${where}: the expression \${{${m[1]}}} may reach a script (pass it through env)`);
  }
}

export function lint(text) {
  const out = [];
  let doc;
  try { doc = parse(text); } catch (e) { return [`unsupported YAML: ${e.message}`]; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return ['not a workflow mapping'];
  const on = doc.on;
  if (!on || typeof on !== 'object' || Array.isArray(on)) out.push('`on:` must be a block mapping of triggers');
  else for (const [t, cfg] of Object.entries(on)) {
    if (!TRIGGERS.has(t)) out.push(`trigger ${t} is not allowed`);
    const filtered = cfg && typeof cfg === 'object' && ('paths' in cfg || 'paths-ignore' in cfg);
    if (filtered) out.push(`a paths filter under ${t}`);
  }
  const perms = doc.permissions;
  if (!perms || typeof perms !== 'object') out.push('no top-level permissions block');
  else {
    for (const [k, v] of Object.entries(perms)) {
      if (!['read', 'none'].includes(v)) out.push(`top-level permission ${k}: ${v}`);
    }
  }
  const jobs = doc.jobs;
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs)) return [...out, 'no jobs mapping'];
  for (const [name, job] of Object.entries(jobs)) {
    if (!job || typeof job !== 'object') { out.push(`job ${name} is not a mapping`); continue; }
    for (const [k, v] of Object.entries(job.permissions || {}))
      if (!(JOB_PERMS[k] || []).includes(v)) out.push(`job ${name}: permission ${k}: ${v} is not allowed`);
    if (job.uses) {
      if (!String(job.uses).startsWith('./.github/workflows/')) out.push(`job ${name}: only local reusable workflows`);
      for (const [k, v] of Object.entries(job.with || {})) exprs(v, `job ${name} with.${k}`, out);
      continue;
    }
    const on = JSON.stringify(job['runs-on']);
    if (!RUNNERS.has(job['runs-on'])) out.push(`job ${name}: runs-on ${on} is not a GitHub-hosted image`);
    const t = job['timeout-minutes'];
    if (!t) out.push(`job ${name} has no timeout-minutes`);
    else if (!(/^\d+$/.test(t) && +t <= 15) && !/^\$\{\{\s*inputs\.minutes\s*\}\}$/.test(t))
      out.push(`job ${name}: timeout-minutes ${t} is over the 15-minute cap`);
    for (const [si, step] of (Array.isArray(job.steps) ? job.steps : []).entries()) {
      if (!step || typeof step !== 'object') { out.push(`job ${name} step ${si + 1} is not a mapping`); continue; }
      if (step.uses && !String(step.uses).startsWith('./') && !/@[0-9a-f]{40}$/.test(step.uses))
        out.push(`${step.uses} is not pinned by a full commit sha`);
      if (step.run !== undefined) exprs(step.run, `job ${name} step ${si + 1} run`, out);
      for (const [k, v] of Object.entries(step.with || {})) exprs(v, `job ${name} step ${si + 1} with.${k}`, out);
    }
  }
  return out;
}

export default {
  name: 'workflows',
  budgetMs: 2000,
  plantExpect: [/is not a GitHub-hosted image/, /is not pinned by a full commit sha/, /a paths filter/,
    /may reach a script/, /has no timeout-minutes/, /over the 15-minute cap/, /with\.run: the expression/,
    /unsupported YAML/, /no top-level permissions block/],
  run(root) {
    const dir = join(root, '.github/workflows');
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : [];
    const failures = [];
    for (const f of files) for (const p of lint(readFileSync(join(dir, f), 'utf8'))) failures.push(`${f}: ${p}`);
    return { inputs: files.length, failures };
  },
};
