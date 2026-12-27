// Public Portable Doc pack only. Pin both the revision and the golden manifest. Read data, never execute it.
// The upstream reports are CI observations at that pin. This does not rerun Barkpark's six renderer toolchains.
import { inlinePainted } from './m5-host-paint.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export const PIN = 'fff0ad7278f24f67d97f99c92d06d5feecf52e3c';
const STAMP = '4bcc04f0a7ce4753d54d6251ddad0c1f2381f057a05200ff77724cbcfd565571';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const MODES = {
  elixir: 'dom', 'editor-canvas': 'dom', react: 'dom', mobile: 'text', pdrender: 'text', 'pdrender-wasm': 'text',
};

/** The pauses between the tries, in ms: 90 seconds in all. The CI job this runs in has few minutes to spare. */
const PAUSES = [1000, 4000, 10000, 25000, 50000];

/** Offline: PORTABLE_DOC_DIR can point at any checkout containing PIN. Never read uncommitted files.
 * @param {string} path @param {(ms: number) => Promise<unknown>} [wait] a test hands one that takes no time */
export async function read(path, wait = delay) {
  const dir = process.env.PORTABLE_DOC_DIR;
  if (dir) return execFileSync('git', ['-C', dir, 'show', `${PIN}:${path}`]);
  const url = `https://raw.githubusercontent.com/FRIKKern/portable-doc/${PIN}/${path}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      // GitHub can answer 503 for a while. A file that still can't be read after the last try is red.
      if (attempt >= PAUSES.length) throw new Error(`${path} could not be read from GitHub in ${attempt + 1} tries, `
        + `with ${PAUSES.reduce((sum, ms) => sum + ms) / 1000} seconds of waiting between them. The last one: `
        + `${error.message}. No block was compared. Run it again when GitHub answers.`, { cause: error });
      await wait(PAUSES[attempt]);
    }
  }
}

export function checkReports(reports, types) {
  assert.ok(types.length && new Set(types).size === types.length, 'empty or duplicate block types');
  assert.deepEqual(reports.map((r) => r.renderer).sort(), Object.keys(MODES).sort(), 'renderer inventory');
  for (const { renderer, reference, compare, pack_stamp, ran_at_sha, rows } of reports) {
    assert.equal(pack_stamp, STAMP, `${renderer} stale pack`);
    assert.match(ran_at_sha, /^[0-9a-f]{40}$/);
    assert.equal(compare, MODES[renderer]);
    assert.equal(reference ?? false, renderer === 'elixir', `${renderer} reference mismatch`);
    assert.deepEqual(rows.map((r) => r.type).sort(), [...types].sort(), `${renderer} block inventory`);
    for (const row of rows) {
      assert.ok(['pass', 'fail', 'missing', 'unchecked'].includes(row.status), 'unknown result');
      assert.ok([undefined, 'native-structure', 'host-paint'].includes(row.via), 'unknown rendering path');
      assert.ok(!row.reference, 'a block cannot score its own reference');
    }
  }
}

export async function loadPack() {
  const stamp = await read('goldens/stamp.json');
  assert.equal(sha(stamp), STAMP, 'unexpected public pack');
  const { files } = JSON.parse(stamp.toString());
  const paths = Object.keys(files).filter((path) => /^blocks\/[a-z0-9-]+\.golden\.json$/.test(path));
  assert.equal(paths.length, 46, 'public block inventory');
  const goldens = [];
  for (let i = 0; i < paths.length; i += 4) {
    goldens.push(...await Promise.all(paths.slice(i, i + 4).map(async (path) => {
      const bytes = await read(`goldens/${path}`);
      assert.equal(sha(bytes), files[path], path);
      const golden = JSON.parse(bytes.toString());
      assert.equal(path, `blocks/${golden.type}.golden.json`);
      assert.equal(golden.input.type, golden.type);
      assert.ok(golden.expectedHtml.trim(), `${path} empty reference`);
      return golden;
    })));
  }
  const reports = await Promise.all(Object.keys(MODES).map(async (name) => {
    const report = JSON.parse((await read(`conformance/${name}.json`)).toString());
    assert.equal(report.renderer, name);
    return report;
  }));
  const types = goldens.map((g) => g.type);
  checkReports(reports, types);
  const canvas = reports.find(r => r.renderer === 'editor-canvas');
  assert.equal(canvas.ran_at_sha, '7aa7c7007e9e99e46611e0a6e076b3f7ca11eff8', 'review canvas wiring at this revision');
  return { reports, goldens, types, painted: await inlinePainted(read, types) };
}
