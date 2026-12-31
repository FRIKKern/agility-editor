// The heading link target tests run one look per file, scripts/<test>-<width>-<scheme>.test.mjs, so node --test can
// shard them apart, and each file reads its look from its name (lookOf). The files must be LOOKS exactly: a look with
// no file would never run, and a file with no look throws.
import { deepEqual, ok } from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { LOOKS } from '../test-support/heading-anchor-page.mjs';

const SPLIT = ['dev-heading-anchor', 'dev-heading-anchor-removed'];

for (const name of SPLIT) {
  test(`${name} has one test file per look in LOOKS`, () => {
    const pattern = new RegExp(`^${name}-(\\w+)-(\\w+)\\.test\\.mjs$`);
    const looks = readdirSync(new URL('.', import.meta.url))
      .flatMap((file) => file.match(pattern)?.slice(1).join('-') ?? []);
    ok(looks.length > 0, `no ${name}-<width>-<scheme>.test.mjs files`);
    deepEqual(looks.sort(), LOOKS.map((look) => look.join('-')).sort());
  });
}
