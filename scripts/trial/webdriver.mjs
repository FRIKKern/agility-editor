// The browsers of a GitHub Mac over plain WebDriver (https://w3c.github.io/webdriver), with no package: one driver
// process and one session each. Everything that goes wrong is an error with the driver's own words.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

/** GitHub's Macs name the folder of each driver. @param {string} folder @param {string} name */
const driver = (folder, name) => process.env[folder] ? join(process.env[folder], name) : name;
/** A question on the way out of a page is answered. Safari is not asked for it: it may refuse what it doesn't know. */
const ACCEPT = { unhandledPromptBehavior: 'accept' };
/** @type {Record<string, { command: string, args: (port: number) => string[], caps: object }>} */
export const BROWSERS = {
  Chrome: { command: driver('CHROMEWEBDRIVER', 'chromedriver'), args: (port) => [`--port=${port}`],
    caps: { browserName: 'chrome', ...ACCEPT, 'goog:chromeOptions': {
      // Without a window on the screen, or the Mac's low screen cuts the page to 484 px.
      args: ['--headless=new', '--no-first-run', '--no-default-browser-check',
        '--disable-search-engine-choice-screen'] } } },
  Firefox: { command: driver('GECKOWEBDRIVER', 'geckodriver'), args: (port) => ['--port', String(port)],
    caps: { browserName: 'firefox', ...ACCEPT } },
  Safari: { command: '/usr/bin/safaridriver', args: (port) => ['-p', String(port)], caps: { browserName: 'safari' } },
};

const freePort = () => new Promise((done, reject) => {
  const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    server.close(() => done(port));
  });
});

/** @param {string} name one of BROWSERS */
export async function startBrowser(name) {
  const { command, args, caps } = BROWSERS[name], port = await freePort(), base = `http://localhost:${port}`;
  const child = spawn(command, args(port), { stdio: 'ignore' });
  let gone = '';
  child.once('error', ({ message }) => { gone = message; });
  child.once('exit', (code) => { gone ||= `${command} ended with ${code}`; });
  /** @param {string} method @param {string} path @param {object} [body] @param {number} [ms] */
  const ask = async (method, path, body, ms = 30000) => {
    if (gone) throw new Error(gone);
    const answer = await fetch(base + path, { method, signal: AbortSignal.timeout(ms),
      ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) });
    const { value } = /** @type {any} */ (await answer.json());
    if (value?.error) throw new Error(`${method} ${path.split('/').slice(3).join('/')}: ${value.error}: `
      + String(value.message).split('\n')[0]);
    return value;
  };
  const stop = () => { child.kill(); };
  try {
    for (let tries = 0; ; tries++) {
      try { await ask('GET', '/status', undefined, 2000); break; } catch (error) {
        if (gone || tries > 40) throw new Error(gone || `no answer from ${command}: ${error.message}`);
        await sleep(250);
      }
    }
    const capabilities = { alwaysMatch: caps };
    /** @type {any} */ let made;
    for (let tries = 0; !made; tries++) {
      try { made = await ask('POST', '/session', { capabilities }, 60000); } catch (error) {
        if (tries > 1) throw error;
        await sleep(2000);
      }
    }
    const at = `/session/${made.sessionId}`;
    /** @param {string} path @param {object} body */
    const post = (path, body) => ask('POST', at + path, body);
    return {
      version: `${made.capabilities.browserName} ${made.capabilities.browserVersion}`,
      go: (/** @type {string} */ url) => post('/url', { url }),
      window: (/** @type {number} */ width, /** @type {number} */ height) =>
        post('/window/rect', { x: 0, y: 0, width, height }),
      /** Runs `script` in the page. @param {string} script @param {any[]} args @returns {Promise<any>} */
      run: (script, ...args) => post('/execute/sync', { script, args }),
      /** Into the page's frame for the keys, or out again. @param {number | null} id */
      frame: (id) => post('/frame', { id }),
      /** @param {object[]} actions */
      mouse: (actions) => post('/actions', { actions: [{ type: 'pointer', id: 'mouse',
        parameters: { pointerType: 'mouse' }, actions }] }),
      /** Each of `keys` down and up. @param {string[]} keys */
      keys: (keys) => post('/actions', { actions: [{ type: 'key', id: 'keys',
        actions: keys.flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] }),
      letGo: () => ask('DELETE', `${at}/actions`),
      shot: async () => Buffer.from(await ask('GET', `${at}/screenshot`), 'base64'),
      stop: async () => {
        try { await ask('DELETE', at, undefined, 15000); } finally { stop(); }
      },
    };
  } catch (error) {
    stop();
    throw error;
  }
}
