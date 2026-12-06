// Every file under root that the checks read: no .git, no node_modules, no check plants (they are defects on purpose).
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['.git', 'node_modules']);
export function files(root, { plants = false } = {}) {
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      if (SKIP.has(f)) continue;
      const p = join(d, f);
      const rel = relative(root, p);
      if (!plants && /^scripts\/checks\/[^/]+\/plant(\/|$)/.test(rel)) continue;
      if (statSync(p).isDirectory()) walk(p);
      else out.push(rel);
    }
  };
  walk(root);
  return out.sort();
}
