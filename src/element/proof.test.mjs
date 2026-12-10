import assert from 'node:assert/strict';
import test from 'node:test';
import { createProofState } from './proof.js';

test('Publish request only passes for the current clean proof and explains other states', () => {
  const proof = createProofState(() => {}, () => {});
  assert.equal(proof.blocker('1', true), 'Run Check page first');
  proof.setProof({ rev: 1, status: 'pass' });
  assert.equal(proof.blocker('1', true), '');
  assert.equal(proof.blocker('1', false), 'Finish the current edit first');
  assert.equal(proof.blocker('2', true), 'Run Check page first');

  const alt = { id: 'missing-alt', status: 'fail', measured: 1 };
  const heading = { id: 'empty-heading', status: 'fail', measured: 2 };
  const accepted = { id: 'reading-order', status: 'accepted', measured: 1 };
  proof.setProof({ rev: '2', status: 'fail', laws: [alt, accepted] });
  assert.equal(proof.blocker('2', true), 'Fix the issue in Proof first');
  proof.setProof({ rev: '2', status: 'fail', laws: [alt, heading] });
  assert.equal(proof.blocker('2', true), 'Fix the issues in Proof first');
  proof.setProof({ rev: '2', status: 'fail' });
  assert.equal(proof.blocker('2', true), 'Fix the issues in Proof first');
  proof.clear();
  assert.equal(proof.blocker('2', true), 'Run Check page first');
});
