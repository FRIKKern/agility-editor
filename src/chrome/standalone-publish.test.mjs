import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { pressReset, standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

const clean = (rev) => ({
  status: 'pass', rev, laws: [],
  diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })),
});

async function fixture(t) {
  const { doc, editor, elements, initial, fetch } = standaloneFixture(t);
  const proofs = [];
  fetch.mock.mockImplementation(async (path, options) => {
    if (path === '/api/proof') return new Promise((resolve) => proofs.push(resolve));
    if (options?.method === 'PUT') return Response.json({ section: JSON.parse(options.body).section, rev: '2' });
    if (path === '/api/reset') return Response.json({ ...initial, rev: '3' });
    return Response.json(initial);
  });
  await bootStandalone(editor);
  const check = () => {
    let completed = Promise.resolve();
    const detail = { waitUntil: (work) => { completed = work; } };
    elements.get('check').dispatchEvent(new CustomEvent('action', { detail }));
    return completed;
  };
  const result = (bundle) => {
    assert.ok(proofs.length, 'waiting for a judge response');
    proofs.shift()(Response.json({ bundle }));
  };
  const publish = (rev = editor.rev) =>
    editor.dispatchEvent(new CustomEvent('bp-agility:publish-request', { detail: { rev } }));
  return { doc, editor, elements, check, result, publish };
}

test('a matching clean proof is handed to the element and opens a focused readiness state', async (t) => {
  const { doc, editor, elements, check, result, publish } = await fixture(t);
  const state = elements.get('proof-state');
  publish();
  assert.notEqual(state.textContent, 'Ready to publish');

  const checking = check();
  assert.equal(state.textContent, 'Checking');
  result(clean(1));
  await checking;
  assert.equal(state.textContent, 'Clean on Web');
  assert.equal(elements.get('proof-summary').textContent, 'Layout holds at all 5 widths.');
  assert.deepEqual(editor.proofBundle, clean(1));
  publish('0');
  assert.equal(state.textContent, 'Clean on Web');
  assert.notEqual(doc.activeElement, state);
  publish();
  assert.equal(state.textContent, 'Ready to publish');
  assert.equal(doc.activeElement, elements.get('proof-status'));
  assert.equal(elements.get('proof-summary').textContent,
    'Publishing happens on the server. Nothing was sent from here.');

  const again = check();
  assert.equal(editor.proofBundle, null);
  publish();
  assert.equal(state.textContent, 'Checking');
  const fail = { ...clean(1), status: 'fail', laws: [{ id: 'missing-alt', status: 'fail', measured: 1 }] };
  result(fail);
  await again;
  publish();
  assert.equal(state.textContent, 'Blocked');
  assert.deepEqual(editor.proofBundle, fail);
});

test('a proof in flight during an edit cannot make the saved draft ready', async (t) => {
  const { editor, elements, check, result, publish } = await fixture(t);
  const state = elements.get('proof-state');
  const first = check();
  result(clean('1'));
  await first;

  const inFlight = check();
  editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  assert.equal(editor.rev, '2');
  assert.equal(editor.proofBundle, null);
  result(clean('1'));
  await inFlight;
  publish();
  assert.equal(state.textContent, 'Unchecked');

  const stale = check();
  result(clean('1'));
  await stale;
  assert.equal(state.textContent, 'Unchecked');
  assert.equal(editor.proofBundle, null);

  const current = check();
  result(clean('2'));
  await current;
  publish();
  assert.equal(state.textContent, 'Ready to publish');
  pressReset(elements);
  await setImmediate();
  assert.equal(editor.rev, '3');
  assert.equal(editor.proofBundle, null);
  assert.equal(state.textContent, 'Unchecked');
});
