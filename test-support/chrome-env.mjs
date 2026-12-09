import { once } from 'node:events';
import { createServer } from 'node:net';

/** Asks the OS for a loopback TCP port and releases it before Chrome binds. */
export async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve(undefined);
    });
  });
  return port;
}

/** Points CHROME at `path` for one test and restores the previous value after it. */
export function useChrome(/** @type {import('node:test').TestContext} */ t, /** @type {string} */ path) {
  const previous = process.env.CHROME;
  process.env.CHROME = path;
  t.after(() => {
    if (previous === undefined) delete process.env.CHROME;
    else process.env.CHROME = previous;
  });
}
