// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now } = await trees();
let bad = 0;
mkdirSync('trial-out', { recursive: true });
const env = { ...process.env, CI: '1' };
const go = (name, cwd, files, more = []) => { const from = Date.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...more, ...files],
    { cwd, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000, env });
  writeFileSync(`trial-out/${name}.txt`, `${stdout}${stderr}
${name} took ${Date.now() - from} ms`); bad += status ?? 1; };
const dev = (...names) => names.map((name) => `scripts/dev-${name}.test.mjs`);
go('repo', now.dir, [resolve('scripts/author-trial/repo.mjs')]);
go('mended', now.dir, dev('writing-edges', 'viewport'), ['--test-concurrency=2']);
go('rest', now.dir, dev('add-during-save', 'block-palette-order', 'canvas-text-phone', 'conflict-phone', 'empty-page', 'inspector-apply', 'inspector-reach', 'keep-place-gone', 'large-text-frame', 'mail-preview', 'note-sentences', 'photo-replaced', 'picture-drop-edges', 'quote-look', 'replace-sample-words', 'rtl-words', 'save-leave', 'scout7-finish', 'starter-note', 'surface-parity', 'undo-note', 'viewport-phone', 'wide-choice'), ['--test-concurrency=4']);
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
