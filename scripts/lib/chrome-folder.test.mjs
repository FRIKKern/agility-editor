// What a dead run left of a port's folder is cleared away, and never one that a living process has. In a folder of this
// test's own, without a browser.
import { deepEqual, doesNotReject, equal, match, ok, rejects } from 'node:assert/strict';
import childProcess from 'node:child_process';
import { once } from 'node:events';
import fs, { existsSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, rmSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { letGo } from './chrome-folder.mjs';
import { closeOwnedChrome, ownChrome, takeWhenFree } from './chrome-process.mjs';

const processUrl = new URL('./chrome-process.mjs', import.meta.url).href;
const dead = () => childProcess.spawnSync(process.execPath, ['-e', '']).pid;
const HOUR = new Date(Date.now() - 3600_000);

/** A folder as a dead run leaves it. @param {string} dir @param {object | string} [says] its owner file */
function leave(dir, says) {
  mkdirSync(dir);
  writeFileSync(`${dir}/Local State`, '');
  if (says !== undefined) {
    writeFileSync(`${dir}/chrome-owner.json`, typeof says === 'string' ? says : JSON.stringify(says));
    utimesSync(`${dir}/chrome-owner.json`, HOUR, HOUR);
  }
}
const old = (/** @type {string} */ dir) => utimesSync(dir, HOUR, HOUR);

/** @type {Record<string, (dir: string) => void>} */
const LEFT = {
  'a folder with nothing in it': (dir) => { mkdirSync(dir); old(dir); },
  'a folder without an owner file': (dir) => { leave(dir); old(dir); },
  'an empty owner file': (dir) => leave(dir, ''),
  'an owner file cut short': (dir) => leave(dir, '{"owner":12'),
  'a dead owner': (dir) => leave(dir, { owner: dead() }),
  'a dead owner, and one that died while it cleared': (dir) => {
    leave(dir, { owner: dead() });
    symlinkSync(String(dead()), `${dir}/.reaping-chrome`);
  },
  'a dead owner, and a clearing lock that names nobody': (dir) => {
    leave(dir, { owner: dead() });
    mkdirSync(`${dir}/.reaping-chrome`);
    old(`${dir}/.reaping-chrome`);
  },
};

/** The place of a port folder, in a folder of this test's own. @param {import('node:test').TestContext} t */
function place(t) {
  const own = mkdtempSync(`${tmpdir()}/chrome-port-`);
  t.after(() => rmSync(own, { recursive: true, force: true }));
  return { own, dir: `${own}/port` };
}

test('every kind of leftover is cleared away, also one with the number this process has now', async (t) => {
  const { own, dir } = place(t);
  for (const [what, make] of Object.entries({ ...LEFT, 'our number': (/** @type {string} */ d) =>
    leave(d, { owner: process.pid }) })) {
    make(dir);
    await doesNotReject(takeWhenFree(dir, { waitMs: 0 }), what);
    deepEqual(readdirSync(dir), ['chrome-owner.json'], what);
    letGo(dir);
    deepEqual(readdirSync(own), [], what);
  }
});

test('a folder that may be in use stays, and is named as a possible leftover', async (t) => {
  const { dir } = place(t);
  /** @type {[() => void, RegExp][]} */
  const cases = [
    [() => leave(dir, { owner: process.ppid }), new RegExp(`port is taken by process ${process.ppid},`)],
    [() => leave(dir), /is taken by process \(not known\)/],
    [() => { leave(dir, { owner: dead() }); symlinkSync(String(process.ppid), `${dir}/.reaping-chrome`); }, /is taken/],
  ];
  for (const [make, says] of cases) {
    make();
    await rejects(takeWhenFree(dir, { waitMs: 0 }), (/** @type {Error} */ error) => {
      match(error.message, says);
      match(error.message, /the folder is left over from a dead one: remove it by hand/);
      return true;
    });
    ok(existsSync(`${dir}/Local State`));
    rmSync(dir, { recursive: true });
  }
});

/** The first removal of a folder moved aside goes as `how` says. @param {import('node:test').TestContext} t
 * @param {(aside: string) => void} how */
function firstRemoval(t, how) {
  let hits = 0;
  const rm = fs.rmSync, mock = t.mock.method(fs, 'rmSync', (path, options) => {
    if (!/\.gone-/.test(path) || hits++) return rm(path, options);
    how(path);
  });
  syncBuiltinESMExports();
  const end = () => { mock.mock.restore(); syncBuiltinESMExports(); };
  t.after(end);
  return { hits: () => hits, end };
}

test('a lock that lands in a folder moved aside while it is removed is removed with it', async (t) => {
  const { own, dir } = place(t);
  /** @type {Record<string, () => unknown>} */
  const ways = {
    'a leftover is cleared': () => { leave(dir, { owner: dead() }); return takeWhenFree(dir, { waitMs: 0 }); },
    'a port is let go': () => letGo(dir),
    'a Chrome is stopped': async () => {
      await takeWhenFree(dir, { waitMs: 0 });
      ownChrome(dir, /** @type {any} */ ({ pid: undefined }));
      await closeOwnedChrome(dir, undefined);
    },
  };
  for (const [what, way] of Object.entries(ways)) {
    const removal = firstRemoval(t, (aside) => {
      for (const name of readdirSync(aside)) rmSync(`${aside}/${name}`);
      symlinkSync('12', `${aside}/.reaping-chrome`);
      rmdirSync(aside); // ENOTEMPTY, from the system itself.
    });
    await doesNotReject(async () => way(), what);
    ok(removal.hits() > 1, `${what}: tried again`);
    removal.end();
    deepEqual(readdirSync(own).filter((name) => name !== 'port'), [], what);
  }
});

test('a folder moved aside that can not be removed is named, and its place is taken all the same', async (t) => {
  const { dir } = place(t), said = t.mock.method(console, 'error', () => {});
  leave(dir, { owner: dead() });
  const removal = firstRemoval(t, () => { throw Object.assign(new Error('EACCES: no'), { code: 'EACCES' }); });
  await takeWhenFree(dir, { waitMs: 0 });
  equal(removal.hits(), 1, 'not tried again');
  equal(said.mock.callCount(), 1);
  match(String(said.mock.calls[0].arguments[0]), /port\.gone-\w+ was moved out of the way .*: EACCES: no/);
  letGo(dir);
});

// Each process tries the same leftover at once. One that gets it looks for 25 ms whether it is still its own.
test('of several processes that clear the same leftover one gets it, and keeps it', { timeout: 120000 }, async (t) => {
  const { own, dir } = place(t), kinds = Object.entries(LEFT), ROUNDS = 200;
  const all = await Promise.all(Array.from({ length: 4 }, async () => {
    const child = childProcess.spawn(process.execPath, ['--input-type=module', '-e', `
      import { readFileSync } from 'node:fs';
      import { letGo } from ${JSON.stringify(new URL('./chrome-folder.mjs', import.meta.url).href)};
      import { takeWhenFree } from ${JSON.stringify(processUrl)};
      const dir = ${JSON.stringify(dir)};
      process.on('message', async (at) => {
        while (Date.now() < at);
        try { await takeWhenFree(dir, { waitMs: 0 }); } catch (error) {
          return process.send(/ is taken by process /.test(error.message) ? 'not free' : String(error));
        }
        let said = 'kept';
        for (const end = performance.now() + 25; said === 'kept' && performance.now() < end;) {
          try {
            const { owner } = JSON.parse(readFileSync(dir + '/chrome-owner.json', 'utf8'));
            if (owner !== process.pid) said = 'process ' + owner + ' has it too';
          } catch (error) { said = 'lost it: ' + error.code; }
        }
        letGo(dir);
        process.send(said);
      });
      process.send('ready');
    `], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, NODE_TEST_CONTEXT: '' } });
    const gone = once(child, 'exit');
    t.after(async () => { child.disconnect(); await gone; });
    await once(child, 'message');
    return child;
  }));
  const wrong = [];
  for (let round = 0; round < ROUNDS; round++) {
    const [what, make] = kinds[round % kinds.length];
    make(dir);
    const said = Promise.all(all.map(async (child) => (await once(child, 'message'))[0]));
    const at = Date.now() + 5;
    for (const child of all) child.send(at);
    const answers = await said;
    const right = answers.includes('kept') && answers.every((a) => ['kept', 'not free'].includes(a));
    if (!right || readdirSync(own).length) {
      wrong.push(`${what}: ${answers.join(', ')}; there now: ${readdirSync(own)}`);
      // So that one bad round is one, and not every one after it.
      for (const name of readdirSync(own)) rmSync(`${own}/${name}`, { recursive: true, force: true });
    }
  }
  deepEqual(wrong, [], `${wrong.length} of ${ROUNDS} rounds`);
});
