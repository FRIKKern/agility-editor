// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/lib/case-files.mjs
// Adapted: case files live in judge/cases/<suite>/ (Fluid Editor's were scripts/cases/<check>/); lines reflowed.
//
// Case files: a suite whose cases would be one long list that every feature appends to runs one file per feature
// instead, so two PRs that add cases never edit the same lines and never conflict. A case file is
// judge/cases/<suite>/<feature>.mjs; its default export takes the helpers its suite hands it and checks one feature.
// They run in file-name order (a plain code-unit sort, the same on every machine). A .mjs file without a default
// function stops the suite: a case file is never skipped.
import { existsSync, readdirSync } from 'node:fs';

/**
 * @param {string} suite
 * @param {object} helpers
 * @param {URL} [base] the cases folder (default: judge/cases/ beside this repo's scripts/)
 * @returns {Promise<number>} how many case files ran
 */
export async function runCaseFiles(suite, helpers, base = new URL('../../judge/cases/', import.meta.url)) {
  const dir = new URL(`${suite}/`, base);
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.mjs')).sort() : [];
  for (const name of names) {
    const mod = await import(new URL(name, dir).href);
    if (typeof mod.default !== 'function') {
      throw new Error(`judge/cases/${suite}/${name}: its default export is not a function`);
    }
    await mod.default(helpers);
  }
  return names.length;
}
