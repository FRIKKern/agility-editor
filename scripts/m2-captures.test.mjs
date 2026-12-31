// The real Chrome journeys run as their own CI job. Exercise the separate sign-off CLI with synthetic ledgers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { plan } from './ci-list.mjs';

const script = fileURLToPath(new URL('./m2-signoff.mjs', import.meta.url));
const check = (input) => spawnSync(process.execPath, [script, '-'], { input, encoding: 'utf8' });
const ids = ['C01', 'C02', 'C03'];
const sha = '0123456789abcdef'.repeat(2) + '01234567';
const signed = `Signed: @FRIKKern | 2025-01-02 | ${sha} | proof/run.md`;
const ledger = ids.map(id => `## ${id}: run\n\n${signed}\n`).join('\n');

function fails(input, reason) {
  const result = check(input);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, reason);
}

test('every PR and main run the standalone M2.3 proof once', () => {
  for (const changed of [null, ['docs/CAPTURES.md'], ['src/element/keyboard.js']]) {
    const jobs = plan(changed).matrix.include;
    assert.equal(jobs.filter(job => job.run === 'node --test scripts/m2-captures.mjs').length, 1);
  }
});

test('three owner signatures with evidence pass', () => {
  const result = check(ledger.replace('proof/run.md', 'https://example.org/runs/1'));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /all 3 captures signed by the owner/);
});

test('the default command reports every pending capture and rejects malformed entries in the real ledger', () => {
  const doc = readFileSync(new URL('../docs/CAPTURES.md', import.meta.url), 'utf8');
  const pending = doc.split(/^## /m).filter(section => /^Signed: unsigned$/m.test(section));
  const expected = pending.map(section => `FAIL ${section.split(':')[0]}: unsigned`);
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, expected.length ? 1 : 0, result.stderr);
  assert.deepEqual(result.stderr.split('\n').filter(Boolean), expected);
});

test('empty input, a missing capture and a missing signature all fail', () => {
  const empty = check('');
  assert.equal(empty.status, 1);
  assert.deepEqual(empty.stderr.trim().split('\n'), ids.map(id => `FAIL ${id}: missing capture`));
  fails(ledger.replace('C03:', 'C04:'), /C03: missing capture/);
  fails(ledger.replace(signed, ''), /C01: expected one Signed: line, found 0/);
  fails(ledger.replace(signed, 'Signed: unsigned'), /C01: unsigned/);
});

test('a duplicate section or signature cannot hide a pending review', () => {
  fails(ledger + '\n## C02: extra\nSigned: unsigned\n', /C02: duplicate capture/);
  fails(ledger.replace(signed, `${signed}\nSigned: unsigned`), /C01: expected one Signed: line, found 2/);
});

test('review requires the owner account, a real date, a full commit and evidence', () => {
  for (const signer of ['reviewer', '@FRIKKern-other', '', 'owner']) {
    fails(ledger.replace('@FRIKKern', signer), /C01: expected owner account/);
  }
  for (const date of ['2025-02-29', '01-02-2025', '2999-01-01', '']) {
    fails(ledger.replace('2025-01-02', date), /C01: invalid review date/);
  }
  for (const commit of ['1234567', '0'.repeat(40), 'g'.repeat(40), '']) {
    fails(ledger.replace(sha, commit), /C01: invalid commit SHA/);
  }
  for (const evidence of ['', 'N/A', 'pending', 'TBD', 'https://', '../file', 'https://example.org']) {
    fails(ledger.replace('proof/run.md', evidence), /C01: missing or invalid evidence/);
  }
  fails(ledger.replace(' | proof/run.md', ''), /C01: expected owner .* evidence/);
});
