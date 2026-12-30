// catalogHtml reads a catalog block, its parts and its options as own data, each object described once per call:
// no getter runs, no polluted prototype supplies a word, part or setter call, a revoked or throwing proxy draws ''
// without a raw TypeError, and replacing a built-in after load changes nothing it draws.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { catalogHtml } from './page-render-catalog.js';

/** @typedef {Record<string, unknown>} Data */
const say = (/** @type {string} */ text) => `[${text}]`;
/** @param {Data} block @param {string[]} at */
const child = (block, at) => `<c ${at[at.length - 1]} ${String(block.type)}>`;
const opts = () => ({ mark: 'data-block="b"', escape: say, at: ['s', 'b'], child });
/** @param {unknown} block @param {unknown} [options] */
const draw = (block, options = opts()) => catalogHtml(/** @type {never} */ (block), /** @type {never} */ (options));

test('a revoked or throwing proxy, a lying length or a throwing escaper draws \'\' and never throws', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const thrower = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const lying = new Proxy([{ title: 'a' }, { title: 'b' }], {
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value: 3, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, key),
  });
  const steps = (/** @type {unknown} */ list) => draw({ type: 'steps', steps: list });
  /** @type {string[]} */ const out = [];
  for (const run of [() => draw(revoked.proxy), () => draw(thrower), () => draw({ type: 'eyebrow', text: 'x' },
    revoked.proxy), () => draw({ type: 'eyebrow', text: 'x' }, { ...opts(), at: revoked.proxy }),
  () => steps(revoked.proxy), () => steps(thrower), () => steps(lying), () => steps([revoked.proxy, thrower]),
  () => draw({ type: 'eyebrow', text: revoked.proxy }), () => draw({ type: 'gallery', items: [revoked.proxy] })]) {
    out[out.length] = run();
  }
  deepEqual(out, ['', '', '', '', '', '', '', '', '', '']);
  let touched = 0;
  const error = new Proxy({}, { get() { touched += 1; }, getPrototypeOf() { touched += 1; return null; } });
  const failing = () => { throw error; };
  equal(draw({ type: 'eyebrow', text: 'x' }, { ...opts(), escape: failing }), '');
  equal(draw({ type: 'eyebrow', text: 'x' }, { ...opts(), escape: () => 7 }), '', 'an escaper must return text');
  equal(touched, 0, 'the thrown error is left alone');
  const one = draw({ type: 'expandable', summary: 'S', blocks: [{ type: 'a' }, { type: 'b' }] },
    { ...opts(), child: (/** @type {Data} */ block) => { if (block.type === 'a') throw error; return 'B'; } });
  ok(one.endsWith('[S]</summary>B</details>'), one);
  equal(touched, 0);
});
