// A pane's leads come from built-ins taken at load: a page that later replaces String.prototype.trimEnd or Reflect,
// plants an Array.prototype index setter or an Object.prototype get or set, never changes or intercepts a lead. A type
// that is a proxy, revoked or not, or an object with getters is only compared, so no trap or getter ever runs. Every
// planted member is put back in a finally.
import assert from 'node:assert/strict';
import test from 'node:test';
import { leads as read } from './tui-callout.js';

// Hostile types are the point here, so the checked signature is widened.
/** @type {(type: any) => string[]} */ const leads = read;

const CALLOUT = ['▌ ', '▌'];

test('each call hands back a fresh list, so changing one never changes the next', () => {
  const first = leads('callout');
  first[0] = 'Changed';
  first.push('More');
  assert.deepEqual(leads('callout'), CALLOUT);
  assert.notEqual(leads('quote'), leads('quote'));
});
