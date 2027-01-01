import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { openTab } from '../../src/element/chrome-harness.mjs';
import { freePort } from '../../test-support/chrome-env.mjs';
import { startDevServer } from '../dev.mjs';
import { loadBarkuiAssets, PARTS, readOneFile, resolveAsset } from './barkui-serve.mjs';
import { startTestChrome } from './chrome.mjs';
import { oneFile, writeOneFile } from './one-file.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const ONE = '/one-file.js', EDITOR = '/src/element/bp-agility.js';
/** The file the page asks for only when something opens from the bottom of a phone. @param {string} code */
const sheetIn = (code) => code.match(/import\('([^']+\/sheet-presentation\.js)'\)/)?.[1] ?? '';
const { env } = process;

/** Sets what scripts/ci-tests.mjs sets, until the test ends.
 * @param {import('node:test').TestContext} t @param {Record<string, string | undefined>} values */
function setEnv(t, values) {
  const before = { ...env };
  const set = (/** @type {Record<string, string | undefined>} */ to) => {
    for (const name of Object.keys(values)) if (to[name] === undefined) delete env[name]; else env[name] = to[name];
  };
  t.after(() => set(before));
  set(values);
}

test('the page runs the one file, and what a test or a later file imports is the same copy', { timeout: 120_000 },
  async (t) => {
    if (env.AGILITY_KEEP_FILES === '1') {
      assert.ok(env.AGILITY_ONE_FILE, 'this part put the files together (the reason it did not is at its start)');
    } else {
      const dir = mkdtempSync(join(tmpdir(), 'one-file-'));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      setEnv(t, { AGILITY_KEEP_FILES: '1', AGILITY_ONE_FILE: join(dir, 'page.json') });
      await writeOneFile(ROOT, String(env.AGILITY_ONE_FILE));
    }
    const port = await freePort();
    await startTestChrome(t, port);
    const server = await startDevServer(0);
    const tab = await openTab(port);
    try {
      await tab.send('Page.navigate', { url: server.url });
      let ready = false;
      for (let i = 0; i < 600 && !ready; i++, await setTimeout(50))
        ready = await tab.evaluate(`document.readyState === 'complete'
          && document.querySelector('bp-agility')?.readOnly === false`).catch(() => false);
      assert.ok(ready, 'the page is open');
      const scripts = `performance.getEntriesByType('resource').map(({ name }) => new URL(name).pathname)
        .filter((path) => path.endsWith('.js'))`;
      const made = readOneFile(ROOT) ?? {}, sheet = sheetIn(String(made[ONE]?.body));
      const asked = await tab.evaluate(scripts);
      assert.ok(asked.includes(ONE) && asked.length < 30, `it asked for ${asked.length} scripts`);
      assert.ok(sheet && !asked.includes(sheet), 'a file the page needs later is asked for then');
      assert.equal(await tab.evaluate(`import('${EDITOR}').then(({ BpAgility }) =>
        BpAgility === customElements.get('bp-agility'))`), true);
      // That one is a file as it is. All it shares with the page is there already.
      const names = await tab.evaluate(`import('${sheet}').then((all) => Object.keys(all))`);
      assert.ok(names.length, 'it can be imported');
      const shared = (await tab.evaluate(scripts)).filter((/** @type {string} */ path) => !asked.includes(path));
      assert.ok(shared.some((/** @type {string} */ path) => path in made), 'it takes what it shares from the one file');
    } finally { await tab.close(); await server.close(); }
  });

test('each address gives the names its file has, and another checkout or an author gets the files', async (t) => {
  const assets = loadBarkuiAssets(ROOT, PARTS), made = await oneFile(assets);
  assert.ok(Object.keys(made).length > 500);
  const code = made[ONE], sheet = sheetIn(code);
  assert.ok(sheet && !(sheet in made), 'a file the page needs later is not in it');
  const said = (/** @type {string} */ text) => text.match(/\blater:/g)?.length ?? 0;
  const own = Object.keys(made).filter((path) => path !== ONE)
    .reduce((sum, path) => sum + said(String(resolveAsset(assets, path)?.body ?? assets.boot)), 0);
  assert.ok(own);
  assert.equal(said(code), own, 'nothing of the editor’s own is taken out');
  const names = [...String(resolveAsset(assets, '/src/model/doc-fields.js')?.body)
    .matchAll(/^export (?:async )?(?:const|function|class) (\w+)/gm)].map(([, name]) => name);
  assert.ok(names.length);
  for (const name of names) assert.match(made['/src/model/doc-fields.js'], new RegExp(` as ${name}\\b`));
  const dir = mkdtempSync(join(tmpdir(), 'one-file-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  setEnv(t, { AGILITY_ONE_FILE: join(dir, 'page.json') });
  const file = join(dir, 'one-file.mjs');
  writeFileSync(file, code);
  assert.equal(spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' }).stderr, '', 'it is code');
  await writeOneFile(ROOT, String(env.AGILITY_ONE_FILE));
  assert.ok(readOneFile(ROOT)?.[EDITOR]);
  assert.equal(readOneFile(dir), undefined, 'of another checkout');
  delete env.AGILITY_ONE_FILE;
  assert.equal(readOneFile(ROOT), undefined, 'when nothing was put together');
});

test('a file that asks for something the page does not have is named', async () => {
  const assets = loadBarkuiAssets(ROOT, PARTS);
  await assert.rejects(oneFile({ ...assets, importMap: { imports: {}, scopes: {} } }),
    /\/barkui\/boot\.js asks for \S+, which the import map does not have/);
  await assert.rejects(oneFile({ ...assets, boot: "import '/src/gone.js';" }), /the page has no \/src\/gone\.js/);
});
