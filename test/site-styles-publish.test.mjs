// Site styles refuse failing pairs all the way to the editor: the judge's bundle for a page whose declared site
// styles hold one pair below its floor fails contrast, and the editor's proof state then keeps Publish shut, as it
// does for any failing law. The same page with passing site styles publishes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../judge/judge.mjs';
import { createProofState, requestPublish } from '../src/element/proof.js';

const clean = () => loadSnapshot(new URL('../judge/mutations/clean/snapshot.json', import.meta.url).pathname);
const styled = (fg) => ({ ...clean(), site_styles: { skins: [{ pairs: [
  { kind: 'normal', light: { fg: '#0a0a0a', bg: '#ffffff' }, dark: { fg: '#ffffff', bg: '#0a0a0a' } },
  { kind: 'ui', light: { fg, bg: '#ffffff' }, dark: { fg: '#ffffff', bg: '#0a0a0a' } },
] }] } });

/** The editor's gate for `bundle`: what its proof state says and whether Publish sends a request. */
function gate(bundle) {
  const proof = createProofState(() => {}, () => {});
  proof.setProof(bundle);
  const rev = String(bundle.rev);
  const sent = [];
  const el = { readOnly: false, docId: bundle.doc_id, rev, proofBundle: bundle, getAttribute: () => 'production',
    isProofClean: () => !proof.blocker(rev, true, { blocks: [{}] }) };
  requestPublish(el, (name, detail) => sent.push({ name, detail }));
  return { clean: proof.isClean(rev), blocker: proof.blocker(rev, true, { blocks: [{}] }), sent };
}

test('a site style whose control colour clears 3:1 lets the page publish', () => {
  const bundle = judge(styled('#949494'));
  assert.equal(bundle.status, 'pass');
  const { clean: ok, blocker, sent } = gate(bundle);
  assert.equal(ok, true);
  assert.equal(blocker, '');
  assert.deepEqual(sent.map(({ name }) => name), ['publish-request']);
});

test('a site style one step under 3:1 is refused: the editor keeps Publish shut and says why', () => {
  const bundle = judge(styled('#959595'));
  assert.equal(bundle.status, 'fail');
  assert.deepEqual(bundle.laws.filter(({ status }) => status === 'fail').map(({ id }) => id), ['contrast']);
  const { clean: ok, blocker, sent } = gate(bundle);
  assert.equal(ok, false);
  assert.equal(blocker, 'Fix the issue in Proof first');
  assert.deepEqual(sent, []);
});
