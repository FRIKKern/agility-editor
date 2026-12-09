import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/check.mjs', import.meta.url));

function fixture(root, pendingSignal) {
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
    import { once } from 'node:events';
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    export default async (plant) => {
      const released = once(process, 'message');
      console.log(JSON.stringify({ plant, pid: process.pid }));
      await released;
      writeFileSync(join(process.env.AGILITY_ROOT, 'late'), 'ran');
    };
  `);
  writeFileSync(join(checks, 'next.mjs'), 'export default {};');
  const preload = join(root, 'runner-probe.mjs');
  writeFileSync(preload, `
    import childProcess from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { join } from 'node:path';
    const signal = ${JSON.stringify(pendingSignal ?? null)};
    let active, dispatchSignal;
    if (signal) {
      // Wait for Node to receive the real signal before letting the check finish.
      // Replay the event at the completion boundary with the runner's listeners intact.
      const emit = process.emit;
      process.emit = function (event, ...args) {
        if (event !== signal) return emit.call(this, event, ...args);
        dispatchSignal = () => emit.call(this, event, ...args);
        active.send('finish');
        return true;
      };
    }
    const spawn = childProcess.spawn;
    childProcess.spawn = (command, args, options) => {
      const child = spawn(command, args, options);
      if (args[1] !== '--check-child') return child;
      if (args[2] === 'next.mjs') {
        // A successor can be killed before its module runs. Record the spawn itself.
        writeFileSync(join(process.env.AGILITY_ROOT, 'next-started'), 'ran');
      } else if (signal && args[2] === 'active.mjs') {
        active = child;
        child.once('close', () => {
          // Queue dispatch for the turn after the runner handles child completion.
          setImmediate(() => setImmediate(() => dispatchSignal?.()));
        });
      }
      return child;
    };
    syncBuiltinESMExports();
  `);
  return ['--import', preload, runner];
}

async function withRunner({ pendingSignal, args = [] }, fn) {
  const root = mkdtempSync(join(tmpdir(), 'agility-signals-'));
  try {
    const runner = spawn(process.execPath, [...fixture(root, pendingSignal), ...args], {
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

const posix = { skip: process.platform === 'win32' };
for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  test(`${signal} stops the active check and removes its plant before exit`, posix,
    () => withRunner({}, async ({ root, runner, active, exited }) => {
      assert.ok(runner.kill(signal));
      const exit = await exited;
      assert.throws(() => process.kill(active.pid, 0), { code: 'ESRCH' });
      assert.deepEqual({
        exit, plantAtExit: existsSync(active.plant), late: existsSync(join(root, 'late')),
        next: existsSync(join(root, 'next-started')),
      }, { exit: [status, null], plantAtExit: false, late: false, next: false });
    }));

  for (const final of [false, true]) {
    const args = final ? ['active'] : [];
    test(`pending ${signal} wins over completion of the ${final ? 'final' : 'non-final'} check`, posix,
      () => withRunner({ pendingSignal: signal, args }, async ({ root, runner, active, exited }) => {
        assert.ok(runner.kill(signal));
        const exit = await exited;
        assert.ok(existsSync(join(root, 'late')), 'the check must finish before cancellation');
        assert.deepEqual({
          exit, plantAtExit: existsSync(active.plant), next: existsSync(join(root, 'next-started')),
        }, { exit: [status, null], plantAtExit: false, next: false });
      }));
  }
}
