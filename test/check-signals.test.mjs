import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check.mjs', import.meta.url));

function fixture(root) {
  const checks = join(root, 'scripts/checks');
  const plant = join(checks, 'active/plant');
  mkdirSync(plant, { recursive: true });
  const runner = join(root, 'scripts/check.mjs');
  cpSync(script, runner);
  writeFileSync(join(checks, 'active.mjs'), `
    export default {
      name: 'active', budgetMs: 5000, plantExpect: [/x/],
      run: (root) => ({ inputs: 1, failures: root === process.env.AGILITY_ROOT ? [] : ['x'] }),
    };
  `);
  writeFileSync(join(plant, 'make.mjs'), `
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { setTimeout as delay } from 'node:timers/promises';
    export default async (plant) => {
      console.log(JSON.stringify({ plant, pid: process.pid }));
      await delay(350);
      writeFileSync(join(process.env.AGILITY_ROOT, 'late'), 'ran');
    };
  `);
  writeFileSync(join(checks, 'next.mjs'), `
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    writeFileSync(join(process.env.AGILITY_ROOT, 'next-started'), 'ran');
  `);
  return runner;
}

for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  test(`${signal} stops the active check and removes its plant before exit`, {
    skip: process.platform === 'win32',
  }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'agility-signals-'));
    try {
      const runner = spawn(process.execPath, [fixture(root)], {
        env: { ...process.env, AGILITY_ROOT: root, TMPDIR: root },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const exited = once(runner, 'exit', { signal: AbortSignal.timeout(8000) });
      exited.catch(() => {});
      const lines = createInterface({ input: runner.stdout });
      let active;
      try {
        const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(5000) });
        active = JSON.parse(line);
        assert.ok(existsSync(active.plant), 'the generated plant must exist before cancellation');
        assert.ok(runner.kill(signal));
        const exit = await exited;
        const plantAtExit = existsSync(active.plant);
        await delay(450);
        assert.deepEqual({
          exit, plantAtExit, late: existsSync(join(root, 'late')), next: existsSync(join(root, 'next-started')),
        }, { exit: [status, null], plantAtExit: false, late: false, next: false });
      } finally {
        lines.close();
        runner.kill('SIGKILL');
        if (active) {
          try { process.kill(-active.pid, 'SIGKILL'); } catch { /* The check may already be gone. */ }
        }
        await exited.catch(() => {});
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
