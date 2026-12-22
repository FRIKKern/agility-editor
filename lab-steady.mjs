import { execFileSync, spawn } from 'node:child_process';
const BASE = 'db978d3a840b8e107a36f6e3a72737db181d5302';
const PART = { A: ['surface-parity', 'mail-unsupported', 'callout-follow-ups', 'columns', 'figure-caption'],
  B: ['form-group', 'rich-paragraph', 'start-image', 'empty-image'] };
const EXTRA = { A: ['mail-preview', 'bound-parity'], B: ['callout-look', 'color-scheme', 'live-empty'] };
const part = process.argv[2], sh = (c, a, cwd) => execFileSync(c, a, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
if (part === 'B') {
  try { sh('npx', ['--no-install', 'tsc', '-p', 'jsconfig.json']); console.log('TSC ok'); } catch { console.log('TSC red'); }
  try { sh('node', ['scripts/check.mjs']); console.log('CHECK ok'); } catch { console.log('CHECK red'); }
  try { sh('node', ['--test', 'test/press-when-still.test.mjs', 'test/press-surface.test.mjs']); console.log('UNIT ok'); } catch { console.log('UNIT red'); }
}
sh('git', ['fetch', '-q', '--depth', '1', 'origin', BASE]);
sh('git', ['worktree', 'add', '-q', '--detach', '/tmp/before', BASE]); sh('cp', ['-r', 'node_modules', '/tmp/before/']);
const turns = PART[part].flatMap((f) => [[f, 'before'], [f, 'after'], [f, 'before'], [f, 'after']]).concat(EXTRA[part].map((f) => [f, 'before']));
const all = [], shown = {};
const once = (file, kind) => new Promise((done) => {
  const began = Date.now(); let text = '';
  const c = spawn(process.execPath, ['--test', '--test-reporter=tap', `scripts/dev-${file}.test.mjs`], { cwd: kind === 'before' ? '/tmp/before' : process.cwd() });
  c.stdout.on('data', (d) => { text += d; }); c.stderr.on('data', (d) => { text += d; });
  c.on('close', (code) => {
    all.push({ file, kind, code, ms: Date.now() - began });
    if (code && (shown[file + kind] = (shown[file + kind] ?? 0) + 1) <= 3) {
      const at = text.split('\n').findIndex((l) => /^ *not ok/.test(l));
      console.log('RED', file, kind, text.split('\n').slice(at, at + 40).filter((l) => /not ok|error:|Error|dev-.*mjs:\d+|chrome-env/.test(l)).join(' ').slice(0, 900));
    }
    done();
  });
});
const end = Date.now() + 11.5 * 60000; let n = 0;
await Promise.all(Array.from({ length: 7 }, async () => { while (Date.now() < end) await once(...turns[n++ % turns.length]); }));
for (const [f, k] of new Map(turns.map((t) => [t.join(), t])).values()) {
  const r = all.filter((x) => x.file === f && x.kind === k);
  console.log('TOTAL', JSON.stringify({ file: f, kind: k, runs: r.length, red: r.filter((x) => x.code).length, seconds: Math.round(r.reduce((a, x) => a + x.ms, 0) / r.length / 1000) }));
}
