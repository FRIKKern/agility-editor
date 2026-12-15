// Exercise the CLI's exit status as well as the reason for each failure. Plants use synthetic signatures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./journey-signoff.mjs', import.meta.url));
const check = (input) => spawnSync(process.execPath, [script, '-'], { input, encoding: 'utf8' });
const sha = '0123456789abcdef'.repeat(2) + '01234567';
const signed = `Signed: author | reviewer | 2026-12-12 | ${sha} | proof/run.md`;
const ids = ['J01', 'J02', 'J03', 'J04', 'A01'];
const ledger = ids.map((id) => `## ${id}: run\n\n${signed}\n`).join('\n');

function fails(input, reason) {
  const result = check(input);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, reason);
}

test('five independent sign-offs pass', () => {
  const result = check(ledger);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /all 5 journeys signed/);
});

test('the default command fails for every pending journey and rejects malformed sign-offs in the real ledger', () => {
  const doc = readFileSync(new URL('../docs/JOURNEYS.md', import.meta.url), 'utf8');
  const pending = doc.split(/^## /m).filter((section) => ids.includes(section.split(':')[0]) &&
    /^Signed: unsigned \(a non-builder signs, naming the commit\)$/m.test(section));
  const expected = pending.map((section) => `FAIL ${section.split(':')[0]}: unsigned`).sort();
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(result.status, expected.length ? 1 : 0, result.stderr);
  assert.deepEqual(result.stderr.split('\n').filter(Boolean).sort(), expected);
});

test('an empty ledger fails for every required journey', () => {
  const result = check('');
  assert.equal(result.status, 1);
  assert.deepEqual(result.stderr.trim().split('\n'), ids.map((id) => `FAIL ${id}: missing journey`));
});

test('another journey cannot stand in for A01', () => {
  fails(ledger.replace('## A01:', '## A02:'), /A01: missing journey/);
});

test('a duplicate heading cannot hide an unsigned journey', () => {
  fails(ledger + '\n## J01: again\nSigned: unsigned\n', /J01: duplicate journey/);
});

test('a missing signer line cannot borrow the next journey’s signature', () => {
  fails(ledger.replace(signed, ''), /J01: expected one Signed: line, found 0/);
});

test('two signatures for the same journey fail', () => {
  fails(ledger.replace(signed, `${signed}\n${signed}`), /J01: expected one Signed: line, found 2/);
});

test('the unsigned marker in the ledger fails', () => {
  fails(ledger.replace(signed, 'Signed: unsigned (a non-builder signs, naming the commit)'), /J01: unsigned/);
});

test('the builder cannot sign, including with a different case or an @ prefix', () => {
  for (const signer of ['author', '@Author']) {
    fails(ledger.replace('reviewer', signer), /J01: the builder cannot sign/);
  }
});

for (const [field, value] of Object.entries({
  builder: 'author', signer: 'reviewer', date: '2026-12-12', SHA: sha, evidence: 'proof/run.md',
})) {
  test(`a blank ${field} fails`, () => {
    fails(ledger.replace(value, '  '), new RegExp(`J01: missing .*?${field}`));
  });
}

test('omitting the SHA column fails', () => {
  fails(ledger.replace(` | ${sha}`, ''), /J01: expected builder .* SHA/);
});

test('an impossible date and a malformed commit fail', () => {
  fails(ledger.replace('2026-12-12', '2026-02-30'), /J01: missing or invalid date/);
  fails(ledger.replace(sha, 'not-a-commit'), /J01: missing or invalid commit SHA/);
});

test('placeholders cannot serve as a signer or evidence', () => {
  fails(ledger.replace('reviewer', 'unsigned'), /J01: missing or invalid signer/);
  fails(ledger.replace('proof/run.md', 'TBD'), /J01: missing evidence/);
});
