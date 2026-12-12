import assert from 'node:assert/strict';
import test from 'node:test';
import { NOT_CHECKED, NOTHING_TO_CHECK } from '../chrome/bar.js';
import { createProofState } from './proof.js';

test('Publish request only passes for the current clean proof and explains other states', () => {
  const proof = createProofState(() => {}, () => {});
  const page = { blocks: [{ id: 'b1' }] };
  // The element has no Check page of its own: an embed's author is told what Publish request waits on.
  assert.equal(NOT_CHECKED, 'Waiting for this version to be checked');
  assert.equal(proof.blocker('1', true, page), NOT_CHECKED);
  proof.setProof({ rev: 1, status: 'pass' });
  assert.equal(proof.blocker('1', true, page), '');
  assert.equal(proof.blocker('1', false, page), 'Finish the current edit first');
  assert.equal(proof.blocker('2', true, page), NOT_CHECKED);

  const alt = { id: 'missing-alt', status: 'fail', measured: 1 };
  const heading = { id: 'empty-heading', status: 'fail', measured: 2 };
  const accepted = { id: 'reading-order', status: 'accepted', measured: 1 };
  proof.setProof({ rev: '2', status: 'fail', laws: [alt, accepted] });
  assert.equal(proof.blocker('2', true, page), 'Fix the issue in Proof first');
  proof.setProof({ rev: '2', status: 'fail', laws: [alt, heading] });
  assert.equal(proof.blocker('2', true, page), 'Fix the issues in Proof first');
  proof.setProof({ rev: '2', status: 'fail' });
  assert.equal(proof.blocker('2', true, page), 'Fix the issues in Proof first');
  proof.clear();
  assert.equal(proof.blocker('2', true, page), NOT_CHECKED);
});

test('a page with no blocks never passes: nothing was measured, so Publish request names Start again', () => {
  const proof = createProofState(() => {}, () => {});
  assert.equal(NOTHING_TO_CHECK, 'Nothing to check yet: use Start again on the canvas to bring back the starting '
    + 'blocks.', 'not “add a block”: + Block has nowhere to place one');
  assert.equal(proof.blocker('1', true, { blocks: [] }), NOTHING_TO_CHECK, 'before a check');
  proof.setProof({ rev: '1', status: 'pass' });
  assert.equal(proof.blocker('1', true, { blocks: [] }), NOTHING_TO_CHECK, 'a passing check of it');
  assert.equal(proof.blocker('1', true, { blocks: [{ id: 'b1' }] }), '');
  assert.equal(proof.blocker('1', true, null), 'Finish the current edit first', 'no page loaded yet');
});
