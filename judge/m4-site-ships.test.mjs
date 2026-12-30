// M4.1: the site type, global sections, redirects and sitemap ship. Every check in judge/lib/site-ships.mjs,
// ./lib/site-pages.mjs and ./lib/site-starters.mjs runs over the modules src/ and starters/ ship, and must pass with
// every area at or over its floor. Then each planted fault, made in a throwaway copy of src/ and starters/ (the tree
// itself is never written), must turn its own area red: a proof that cannot fail proves nothing. Pure Node.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, REDIRECT_CHECKS, SITE_CHECKS, siteModules } from './lib/site-ships.mjs';
import { GLOBAL_CHECKS, SITEMAP_CHECKS } from './lib/site-pages.mjs';
import { STARTER_CHECKS } from './lib/site-starters.mjs';

// The starters read the sample site unless AGILITY_SITE_ID names one: the judge's own environment must not choose.
for (const key of Object.keys(process.env)) if (key.startsWith('AGILITY_')) delete process.env[key];

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHECKS = [...SITE_CHECKS, ...REDIRECT_CHECKS, ...GLOBAL_CHECKS, ...SITEMAP_CHECKS, ...STARTER_CHECKS];
// A floor per area, so a check can only be added; an area that loses one, or an empty list, fails.
const FLOOR = { site: 4, redirects: 3, globals: 3, sitemap: 4, starters: 8 };

test('every area has its floor of checks, and an empty audit fails', async () => {
  const counts = Object.fromEntries(Object.keys(FLOOR).map((area) => [area,
    CHECKS.filter((check) => check.area === area).length]));
  for (const [area, floor] of Object.entries(FLOOR)) assert.ok(counts[area] >= floor, `${area}: ${counts[area]}`);
  assert.equal(new Set(CHECKS.map((c) => `${c.area}: ${c.name}`)).size, CHECKS.length, 'each check named once');
  const empty = await audit(await siteModules(ROOT), []);
  assert.throws(() => proven(empty), /nothing was checked/);
});

/** An audit proves something only if it ran checks and none failed. @param {{ ran: number, failures: string[] }} r */
function proven(r) {
  assert.ok(r.ran > 0, 'nothing was checked: an empty audit fails');
  assert.deepEqual(r.failures, []);
}

for (const area of Object.keys(FLOOR)) {
  test(`M4.1 ${area}: every check holds on the shipped src/ and starters/`, async () => {
    const result = await audit(await siteModules(ROOT), CHECKS.filter((check) => check.area === area));
    proven(result);
    assert.equal(result.ran, result.areas[area]);
  });
}

// Each fault is planted in a throwaway copy (src/, starters/, package.json) and must fail a check in its area.
const PLANTS = [
  { name: 'a local redirect that resolves to //host is kept', area: 'redirects', edits: [['src/model/site-paths.js',
    '? null : { url, local };', '? { url, local } : { url, local };']] },
  { name: 'a published starter shows draft pages', area: 'starters', edits: [['src/canvas/site-render.js',
    'options.drafts ?? previewsDrafts(config)', 'options.drafts ?? true']] },
];

/** @type {string[]} */ const copies = [];
after(() => copies.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A copy of src/ and starters/ with each edit made exactly once. @param {string[][]} edits */
function planted(edits) {
  const dir = mkdtempSync(join(tmpdir(), 'm4-site-ships-'));
  copies.push(dir);
  for (const part of ['src', 'starters']) {
    cpSync(join(ROOT, part), join(dir, part), { recursive: true, filter: (f) => !f.includes('node_modules') });
  }
  writeFileSync(join(dir, 'package.json'), readFileSync(join(ROOT, 'package.json')));
  for (const [file, find, replace] of edits) {
    const path = join(dir, file), text = readFileSync(path, 'utf8');
    assert.equal(text.split(find).length, 2, `the plant's text is in ${file} once: ${find}`);
    writeFileSync(path, text.replace(find, () => replace));
  }
  return dir;
}

for (const plant of PLANTS) {
  test(`planted fault fails the proof: ${plant.name}`, async () => {
    const result = await audit(await siteModules(planted(plant.edits)), CHECKS);
    assert.ok(result.failures.some((f) => f.startsWith(`${plant.area}: `)),
      `the planted fault went unnoticed in ${plant.area}: [${result.failures.join(' | ')}]`);
  });
}
