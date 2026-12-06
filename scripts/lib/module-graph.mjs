// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-app-modules.mjs
// Adapted: the re-run under --experimental-vm-modules is a child process (module-worker.mjs) that prints JSON.
// node:vm modules need that flag, so the modules and cycles checks read the graph through here. One read per root.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WORKER = fileURLToPath(new URL('./module-worker.mjs', import.meta.url));
// A hard limit under the check runner's stop (three times a 10 s budget), so a reader that hangs still ends, red.
const LIMIT_MS = 25000;
/**
 * @typedef {{ files: string[], edges: Record<string, string[]>, imports: Record<string, number>,
 *   failures: string[], error?: string }} Graph
 */
const runs = new Map();

/** @param {string} root @returns {Promise<Graph>} */
export function moduleGraph(root) {
  if (!runs.has(root)) runs.set(root, read(root));
  return runs.get(root);
}

/** @param {string} why @returns {Graph} */
const failed = (why) => ({ files: [], edges: {}, imports: {}, failures: [], error: `the module reader ${why}` });

/** @param {string} root @returns {Promise<Graph>} */
function read(root) {
  const args = ['--experimental-vm-modules', '--no-warnings', WORKER, root];
  return new Promise((done) => {
    execFile(process.execPath, args, { encoding: 'utf8', timeout: LIMIT_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 26 },
      (err, stdout, stderr) => {
        const tail = String(stderr).trim().split('\n').slice(-2).join(' ');
        if (err) {
          const why = err.killed ? `did not finish within ${LIMIT_MS / 1000} s` : `exited ${err.code ?? err.signal}`;
          done(failed(`${why}: ${tail}`));
          return;
        }
        try { done(JSON.parse(stdout)); } catch (e) { done(failed(`printed no JSON (${e.message}): ${tail}`)); }
      });
  });
}
