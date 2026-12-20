// TEMPORARY diagnostic (draft PR, closed unmerged): measures what is alive and what is left in the profile when a
// runner that owns Chrome dies on a signal. Not a check; it prints DIAG lines only.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { findChrome, freePort, profileDir, stopChrome } from './chrome.mjs';

const moduleUrl = new URL('./chrome.mjs', import.meta.url).href;
const launch = (port) => spawn(process.execPath, ['--input-type=module', '-e', `
  import { startChrome } from ${JSON.stringify(moduleUrl)};
  const pid = await startChrome(${port});
  await new Promise((done) => process.send(pid, done));
  setInterval(() => {}, 1000);
`], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, NODE_TEST_CONTEXT: '' } });

const table = () => execFileSync('ps', ['-ww', '-axo', 'pid=,ppid=,pgid=,stat=,command='],
  { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\n').flatMap((row) => {
  const m = row.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
  return m ? [{ pid: +m[1], ppid: +m[2], pgid: +m[3], stat: m[4], cmd: m[5] }] : [];
});

// Chrome's tree: the group, anything with the profile flag, and every descendant of those (any group).
function tree(dir, leader) {
  const rows = table();
  const flag = '--user-data-dir=' + dir;
  const pids = new Set(rows.filter((r) => r.pgid === leader || r.pid === leader || r.cmd.includes(flag)).map((r) => r.pid));
  for (let grew = true; grew;) {
    grew = false;
    for (const r of rows) if (!pids.has(r.pid) && pids.has(r.ppid)) { pids.add(r.pid); grew = true; }
  }
  return rows.filter((r) => pids.has(r.pid)).map((r) => ({ ...r, outside: r.pgid !== leader,
    type: (r.cmd.match(/--type=(\S+)/) ?? [, 'browser'])[1], flag: r.cmd.includes(flag) }));
}

// Processes holding a file under the profile open (Linux /proc), whatever their group or command.
function holders(dir) {
  const out = [];
  for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
    try {
      for (const fd of readdirSync(`/proc/${pid}/fd`)) {
        try { if (readlinkSync(`/proc/${pid}/fd/${fd}`).startsWith(dir)) { out.push(+pid); break; } } catch {}
      }
    } catch {}
  }
  return out;
}

const listing = (dir) => {
  try { return execFileSync('find', [dir, '-printf', '%T@ %y %P\n'], { encoding: 'utf8' }).trim().split('\n'); }
  catch (error) { return ['find failed: ' + error.message]; }
};

const ROUNDS = 40;
for (let round = 0; round < ROUNDS; round++) for (const mode of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  test(`DIAG ${mode} round ${round}`, { timeout: 45000, skip: !findChrome() }, async (t) => {
    const port = await freePort();
    const dir = profileDir(port);
    const runner = launch(port);
    const exited = once(runner, 'exit');
    let output = '';
    runner.stdout.on('data', (d) => { output += d; });
    runner.stderr.on('data', (d) => { output += d; });
    const [pid] = await once(runner, 'message', { signal: AbortSignal.timeout(35000) });
    t.after(async () => {
      if (tree(dir, pid).some((r) => !r.stat.startsWith('Z'))) await stopChrome(pid).catch(() => {});
      rmSync(dir, { recursive: true, force: true });
    });
    const before = tree(dir, pid);
    const outside = before.filter((r) => r.outside);
    const line = (what) => t.diagnostic(`DIAG ${mode} r${round} ${what}`);
    line(`before: ${before.length} procs, ${outside.length} outside group ${pid}, ` +
      `${before.filter((r) => !r.flag).length} without flag; types ${before.map((r) => r.type + (r.outside ? '*' : '')).join(',')}`);
    const sent = performance.now();
    runner.kill(mode);
    await exited;
    const atExit = performance.now() - sent;
    const alive = tree(dir, pid).filter((r) => !r.stat.startsWith('Z'));
    const left = existsSync(dir);
    if (alive.length || left || output.trim()) {
      line(`at runner exit (+${Math.round(atExit)} ms): ${alive.length} alive ` +
        `[${alive.map((r) => `${r.pid}/${r.pgid}/${r.stat}/${r.type}`).join(' ')}], profile ${left ? 'LEFT' : 'gone'}, ` +
        `holders [${holders(dir).join(',')}], output ${JSON.stringify(output.slice(-400))}`);
      if (left) line('files: ' + listing(dir).slice(0, 40).join(' | '));
    }
    let gone = -1, removed = -1;
    for (const end = performance.now() + 5000; performance.now() < end; await pause(20)) {
      const now = Math.round(performance.now() - sent);
      if (gone < 0 && !tree(dir, pid).some((r) => !r.stat.startsWith('Z'))) gone = now;
      if (removed < 0 && !existsSync(dir)) removed = now;
      if (gone >= 0 && removed >= 0) break;
    }
    line(`summary exit=${Math.round(atExit)} procsGone=${gone} profileGone=${removed} ` +
      `outside=${outside.length} aliveAtExit=${alive.length} leftAtExit=${left}`);
    if (removed < 0) line('files after 5 s: ' + listing(dir).slice(0, 40).join(' | '));
  });
}
