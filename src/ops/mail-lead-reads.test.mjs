import assert from 'node:assert/strict';
import test from 'node:test';

// Each test replaces built-ins before a fresh copy of mail-lead.js loads, then puts every one back.
const EXPECTED = ' style="font-size: 32px; line-height: 1\\.2; margin: 16px 0 12px;"'
  + '| style="font-size: 18px; line-height: 1\\.5;"'
  + '| style="font-size: 20px; line-height: 1\\.5; font-weight: bold;"';
const TITLE = ' style="font-size: 32px; line-height: 1.2; margin: 16px 0 12px;"';

/** Installs `swaps` ([target, key, descriptor]), runs `body`, then restores every original descriptor, including
 * Array.prototype.length. @param {[object, PropertyKey, PropertyDescriptor][]} swaps
 * @param {() => Promise<void>} body */
async function patched(swaps, body) {
  const kept = swaps.map(([target, key]) => [target, key, Object.getOwnPropertyDescriptor(target, key)]);
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  try {
    for (const [target, key, descriptor] of swaps) Object.defineProperty(target, key, descriptor);
    await body();
  } finally {
    for (const [target, key, descriptor] of kept) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else delete target[key];
    }
    Object.defineProperty(Array.prototype, 'length', length);
  }
  for (const [target, key, descriptor] of kept) {
    assert.deepEqual(Object.getOwnPropertyDescriptor(target, key), descriptor, `${String(key)} is put back`);
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(Array.prototype, 'length'), length);
}

const value = (v) => ({ value: v, writable: true, enumerable: false, configurable: true });
const admits = (pattern, style) => new RegExp(`^(?:${pattern})$`, 'u').test(style);

test('Array.prototype.map and join replaced before load cannot widen the lead pattern', async () => {
  const wide = '[^"]*';
  /** @type {any} */ let lead;
  await patched([
    [Array.prototype, 'map', value(function map() { return [wide]; })],
    [Array.prototype, 'join', value(function join() { return wide; })],
  ], async () => {
    // @ts-expect-error: the query gives a fresh instance of the module, which tsc does not resolve.
    lead = await import('./mail-lead.js?map-join');
  });
  assert.equal(lead.LEAD_STYLE, EXPECTED);
  assert.equal(admits(lead.LEAD_STYLE, ' style="position: fixed; inset: 0;"'), false, 'a foreign style is refused');
  assert.equal(admits(lead.LEAD_STYLE, TITLE), true, 'the lead title is admitted');
});

test('String.prototype.replaceAll replaced before load leaves every dot escaped', async () => {
  /** @type {any} */ let lead;
  const same = value(function replaceAll() { return String(this); });
  await patched([[String.prototype, 'replaceAll', same]], async () => {
    // @ts-expect-error: the query gives a fresh instance of the module, which tsc does not resolve.
    lead = await import('./mail-lead.js?replace-all');
  });
  assert.equal(lead.LEAD_STYLE, EXPECTED);
  assert.equal(admits(lead.LEAD_STYLE, TITLE.replace('1.2', '1x2')), false, 'a dot matches only a dot');
});

test('a getter planted on Array.prototype.map never runs while the module loads', async () => {
  let runs = 0;
  /** @type {any} */ let lead;
  await patched([[Array.prototype, 'map', {
    get() {
      runs += 1;
      throw new Error('map read');
    },
    enumerable: false,
    configurable: true,
  }]], async () => {
    await assert.doesNotReject(async () => {
      // @ts-expect-error: the query gives a fresh instance of the module, which tsc does not resolve.
      lead = await import('./mail-lead.js?map-getter');
    });
  });
  assert.equal(runs, 0);
  assert.equal(lead.LEAD_STYLE, EXPECTED);
  assert.equal(lead.LEAD_TITLE, TITLE);
});
