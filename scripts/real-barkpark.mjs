// This branch only: the workflow here starts the publish checks, then draws the panel and prints its pictures.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const real = spawnSync('node', ['scripts/real-publish.mjs'], { stdio: 'inherit' }).status;
let panel = 0;
if (process.env.BARKPARK_VERSION === 'next') {
  const dir = mkdtempSync(join(tmpdir(), 'publish-'));
  const { EDITOR_KEY: _e, PUBLISHER_KEY: _p, ...env } = process.env;
  panel = spawnSync('node', ['--test', 'scripts/dev-publish-panel.test.mjs'],
    { stdio: 'inherit', env: { ...env, AGILITY_EVIDENCE_DIR: dir } }).status;
  for (const name of readdirSync(dir)) {
    const text = readFileSync(join(dir, name)).toString('base64');
    for (let i = 0; i * 6000 < text.length; i++) console.log(`PIC ${name} ${i} ${text.slice(i * 6000, (i + 1) * 6000)}`);
  }
}
process.exit(real || panel);
