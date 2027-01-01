// How long a Chrome that was asked to go (SIGTERM) is waited for before it is killed. No browser is started.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stopChrome } from './chrome.mjs';

const pid = 12345;

for (const [platform, waits] of /** @type {const} */ ([['linux', false], ['darwin', true]])) {
  test(`Chrome teardown on ${platform} ${waits ? 'waits for' : 'does not wait for'} a Chrome that was asked to go`,
    async (t) => {
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      Object.defineProperty(process, 'platform', { value: platform });
      t.after(() => Object.defineProperty(process, 'platform', descriptor));
      let alive = true;
      const kill = t.mock.method(process, 'kill', (_, signal) => {
        if (!alive) throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
        if (signal === 'SIGKILL') alive = false;
        return true;
      });

      await stopChrome(pid, { stopMs: 120 });
      const looks = kill.mock.calls.map(({ arguments: [, signal] }) => signal).indexOf('SIGKILL') - 1;
      assert.ok(waits ? looks > 1 : looks === 1, `looked ${looks} times before it was killed`);
      assert.equal(alive, false);
    });
}
