import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import * as manifest from './surface-manifest.js';
import { digest } from './surface-manifest-data.js';

// What the manifest finds on a prototype the page planted: never a member the caller left out, and never a toJSON
// or a replaced Hash member. Caller data of any shape, as a host may pass it.
const buildSurfaceManifest = /** @type {(input: unknown, options?: unknown) =>
  ReturnType<typeof manifest.buildSurfaceManifest>} */ (manifest.buildSurfaceManifest);
const fingerprintSurfaceSnapshot = /** @type {(doc: unknown, schema?: unknown) =>
  ReturnType<typeof manifest.fingerprintSurfaceSnapshot>} */ (manifest.fingerprintSurfaceSnapshot);

test('the digest writes the JSON text JSON.stringify writes, skipped members included', () => {
  /** @param {unknown} value */
  const json = (value) => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');
  assert.equal(digest({ a: undefined }), digest({}));
  for (const value of [{ a: undefined, b: 1 }, [undefined, 2], { 2: 'x', b: [true, null, -0, 'é'] }, 'text', null]) {
    assert.equal(digest(value), json(value));
  }
});
