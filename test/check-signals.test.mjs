import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check.mjs', import.meta.url));

function fixture(root, gated) {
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
    import { existsSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    import { setTimeout as delay } from 'node:timers/promises';
    export default async (plant) => {
      console.log(JSON.stringify({ plant, pid: process.pid }));
      if (${gated}) {
        const release = join(process.env.AGILITY_ROOT, 'release-check');
        while (process.connected && !existsSync(release)) await delay(10);
      } else await delay(350);
      writeFileSync(join(process.env.AGILITY_ROOT, 'late'), 'ran');
    };
  `);
  writeFileSync(join(checks, 'next.mjs'), 'export default {};');
  const recordSpawn = join(root, 'record-spawn.mjs');
  // A successor can be killed before its module runs. Record the spawn in the runner itself.
  writeFileSync(recordSpawn, `
    import childProcess from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { join } from 'node:path';
    const spawn = childProcess.spawn;
    childProcess.spawn = (command, args, options) => {
      const child = spawn(command, args, options);
      if (args[1] === '--check-child' && args[2] === 'next.mjs') {
        writeFileSync(join(process.env.AGILITY_ROOT, 'next-started'), 'ran');
      }
      return child;
    };
    syncBuiltinESMExports();
  `);
  return ['--import', recordSpawn, runner];
}

async function withRunner({ gated = false, args = [] }, fn) {
  const root = mkdtempSync(join(tmpdir(), 'agility-signals-'));
  try {
    const runner = spawn(process.execPath, [...fixture(root, gated), ...args], {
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
      await fn({ root, runner, active, exited });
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
}

async function waitForState(pid, ...states) {
  const deadline = performance.now() + 5000;
  while (performance.now() < deadline) {
    const ps = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
    assert.ifError(ps.error);
    assert.ok(ps.status === 0 || ps.status === 1, ps.stderr);
    if (states.includes(ps.stdout.trim()[0] ?? 'gone')) return;
    await delay(10);
  }
  assert.fail(`process ${pid} did not reach ${states.join(' or ')}`);
}

const posix = { skip: process.platform === 'win32' };
for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  test(`${signal} stops the active check and removes its plant before exit`, posix,
    () => withRunner({}, async ({ root, runner, active, exited }) => {
      assert.ok(runner.kill(signal));
      const exit = await exited;
      const plantAtExit = existsSync(active.plant);
      await delay(450);
      assert.deepEqual({
        exit, plantAtExit, late: existsSync(join(root, 'late')), next: existsSync(join(root, 'next-started')),
      }, { exit: [status, null], plantAtExit: false, late: false, next: false });
    }));

  for (const final of [false, true]) {
    const args = final ? ['active'] : [];
    test(`pending ${signal} wins over completion of the ${final ? 'final' : 'non-final'} check`, posix,
      () => withRunner({ gated: true, args }, async ({ root, runner, active, exited }) => {
        assert.ok(runner.kill('SIGSTOP'));
        await waitForState(runner.pid, 'T');
        assert.ok(runner.kill(signal));
        writeFileSync(join(root, 'release-check'), 'finish');
        await waitForState(active.pid, 'Z', 'gone');
        assert.ok(existsSync(join(root, 'late')), 'the check must finish while the runner is stopped');
        assert.ok(runner.kill('SIGCONT'));
        const exit = await exited;
        assert.deepEqual({
          exit, plantAtExit: existsSync(active.plant), next: existsSync(join(root, 'next-started')),
        }, { exit: [status, null], plantAtExit: false, next: false });
      }));
  }
}
