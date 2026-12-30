// The real Chrome journeys run as their own CI job. Exercise the separate sign-off CLI with synthetic ledgers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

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

test('three owner signatures with evidence pass', () => {
  const result = check(ledger.replace('proof/run.md', 'https://example.org/runs/1'));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /all 3 captures signed by the owner/);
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
