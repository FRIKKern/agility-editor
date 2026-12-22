// This branch only: the workflow here starts the publish checks, then draws the panel and prints its pictures.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const real = spawnSync('node', ['scripts/real-publish.mjs'], { stdio: 'inherit' }).status;
// The server takes 60 writes a minute from one key.
spawnSync('sleep', ['65']);
const first = spawnSync('node', ['scripts/first-save-real.mjs'], { stdio: 'inherit' }).status;
let panel = 0;
if (process.env.BARKPARK_VERSION === 'next') {
  const dir = mkdtempSync(join(tmpdir(), 'publish-'));
  const { EDITOR_KEY: _e, PUBLISHER_KEY: _p, ...env } = process.env;
  panel = spawnSync('node', ['--test', 'scripts/dev-publish-panel.test.mjs'],
    { stdio: 'inherit', env: { ...env, AGILITY_EVIDENCE_DIR: dir } }).status;
  for (const name of readdirSync(dir)) {
    const text = readFileSync(join(dir, name)).toString('base64');
    for (let i = 0; i * 6000 < text.length; i++) {
      const line = Buffer.from(`PIC ${name} ${i} ${text.slice(i * 6000, (i + 1) * 6000)}\n`);
      for (let at = 0; at < line.length;) {
        try { at += writeSync(1, line, at); } catch (error) { if (error.code !== 'EAGAIN') throw error; }
      }
    }
  }
}
// The parts of npm run check, once, where the whole repository is.
let checks = 0;
if (process.env.BARKPARK_VERSION === 'in-use') {
  checks = spawnSync('node', ['scripts/check.mjs'], { stdio: 'inherit' }).status
    || spawnSync('npx', ['--no-install', 'tsc', '-p', 'jsconfig.json'], { stdio: 'inherit' }).status;
}
process.exit(real || first || panel || checks);
