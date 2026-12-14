import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { readerProofNotes } from '../../scripts/lib/dev-live-page.mjs';
import { pressReset, standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

const clean = (rev) => ({
  status: 'pass', rev, laws: [],
  diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })),
});

/** @param {import('./standalone-proof.js').ShowIssue} [showIssue] */
async function fixture(t, edit = (initial) => initial, showIssue = undefined) {
  const { doc, editor, elements, initial, fetch } = standaloneFixture(t);
  edit(initial);
  const proofs = [];
  fetch.mock.mockImplementation(async (path, options) => {
    if (path === '/api/proof') return new Promise((resolve) => proofs.push(resolve));
    if (options?.method === 'PUT') return Response.json({ section: JSON.parse(options.body).section, rev: '2' });
    if (path === '/api/reset') return Response.json({ ...initial, rev: '3' });
    return Response.json(initial);
  });
  await bootStandalone(editor, [], showIssue);
  const check = () => {
    let completed = Promise.resolve();
    const detail = { waitUntil: (work) => { completed = work; } };
    elements.get('check').dispatchEvent(new CustomEvent('action', { detail }));
    return completed;
  };
  const result = (bundle, omitted = 0, notes = {}) => {
    assert.ok(proofs.length, 'waiting for a judge response');
    proofs.shift()(Response.json({ bundle, omitted, ...notes }));
  };
  const publish = (rev = editor.rev) =>
    editor.dispatchEvent(new CustomEvent('bp-agility:publish-request', { detail: { rev } }));
  return { doc, editor, elements, check, result, publish };
}

test('a publish request keeps the clean proof and focuses it with the next step', async (t) => {
  const { doc, editor, elements, check, result, publish } = await fixture(t);
  const state = elements.get('proof-state');
  const next = elements.get('proof-next');
  const layout = 'The live page matches the canvas at all 5 widths.';
  publish();
  assert.equal(next.textContent, '', 'an unchecked draft has no next step');

  const status = elements.get('proof-status');
  const stop = () => status.getAttribute('tabindex');
  const checking = check();
  assert.equal(state.textContent, 'Checking');
  assert.equal(stop(), '-1', 'no Tab stop while there is no result to read');
  result(clean(1));
  await checking;
  assert.equal(state.textContent, 'Clean on Web');
  assert.equal(stop(), '0', 'a result is a Tab stop');
  assert.equal(elements.get('proof-summary').textContent, 'The live page matches the canvas at all 5 widths.');
  assert.deepEqual(editor.proofBundle, clean(1));
  publish('0');
  assert.equal(state.textContent, 'Clean on Web');
  assert.notEqual(doc.activeElement, state);
  assert.deepEqual([next.hidden, next.textContent], [true, '']);
  publish();
  assert.deepEqual([state.textContent, elements.get('proof-summary').textContent], ['Clean on Web', layout]);
  assert.equal(doc.activeElement, elements.get('proof-status'));
  assert.deepEqual([next.hidden, next.textContent], [false, 'This version of the page passed Check page and is ready '
    + 'to publish. Your site publishes it; this local copy of the editor doesn’t, so nothing was sent.']);

  const again = check();
  assert.equal(editor.proofBundle, null);
  assert.deepEqual([next.hidden, next.textContent], [true, '']);
  publish();
  assert.equal(state.textContent, 'Checking');
  assert.equal(stop(), '-1');
  assert.equal(next.hidden, true);
  const fail = { ...clean(1), status: 'fail', laws: [{ id: 'missing-alt', status: 'fail', measured: 1 }] };
  result(fail);
  await again;
  publish();
  assert.equal(state.textContent, 'Blocked');
  assert.equal(stop(), '0', 'a blocked result is read too');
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
  assert.equal(state.textContent, 'Not checked yet');

  const stale = check();
  result(clean('1'));
  await stale;
  assert.equal(state.textContent, 'Not checked yet');
  assert.equal(editor.proofBundle, null);

  const current = check();
  result(clean('2'));
  await current;
  publish();
  assert.equal(state.textContent, 'Clean on Web');
  assert.equal(elements.get('proof-next').hidden, false);
  pressReset(elements);
  await setImmediate();
  assert.equal(editor.rev, '3');
  assert.equal(editor.proofBundle, null);
  assert.equal(state.textContent, 'Not checked yet');
  assert.equal(elements.get('proof-next').hidden, true);
});

test('a clean layout whose only heading has no value yet warns, goes to its field, and still publishes',
  async (t) => {
    /** @type {any} */ let draft;
    const shown = [];
    const { editor, elements, check, result, publish } = await fixture(t, (initial) => {
      initial.section.blocks[0].binding = { field: 'title' };
      Object.assign(initial, { fields: [{ name: 'title', title: 'Page title', type: 'string' }] });
      draft = initial;
    }, (id, _back, fix) => { shown.push([id, fix]); });
    const running = check();
    // What the dev server sends: the judge's bundle and what readers get on the live page.
    result(clean(1), 1, readerProofNotes(draft, [], false));
    await running;
    const state = elements.get('proof-state').textContent;
    assert.equal(state, '1 warning on Web', 'never called clean while readers get no heading');
    assert.equal(elements.get('proof-summary').textContent,
      'The live page matches the canvas at all 5 widths. '
        + '1 block is left out until it is filled, so it wasn’t measured.');
    const [row, ...more] = /** @type {any[]} */ (elements.get('proof-issues').children);
    assert.equal(more.length, 0);
    assert.equal(row.children[0], 'Page title has no value yet, so the live page has no heading. Give it a fallback.');
    const show = row.children.at(-1);
    show.isConnected = true;
    assert.equal(show.getAttribute('aria-label'), 'Show Hero on the Web canvas');
    show.children[0].dispatchEvent(new Event('click'));
    assert.deepEqual(shown, [['h1', 'heading']], 'Show goes to the heading’s field');
    assert.equal(editor.isProofClean(), true, 'a warning doesn’t hold Publish request');
    publish();
    assert.match(elements.get('proof-next').textContent,
      /^Checked: 1 block readers won’t see\. It doesn’t block publishing\./);
  });

test('a check moves focus from Check page to its result, read once by focus; focus put elsewhere stays',
  async (t) => {
    const { doc, elements, check, result } = await fixture(t);
    const status = elements.get('proof-status');
    const live = () => status.getAttribute('aria-live');
    doc.activeElement = elements.get('check');
    const first = check();
    assert.equal(live(), null, '"Checking" is spoken by the status region');
    result(clean(1));
    await first;
    assert.equal(doc.activeElement, status, 'focus lands on the result');
    assert.equal(live(), 'off', 'the region is quiet while focus reads the result');
    status.dispatchEvent(new Event('focusout'));
    assert.equal(live(), null, 'once focus leaves, later results are spoken again');

    const elsewhere = elements.get('reset');
    doc.activeElement = elsewhere;
    const second = check();
    result({ ...clean(1), status: 'fail', laws: [{ id: 'missing-alt', status: 'fail', measured: 1 }] });
    await second;
    assert.equal(elements.get('proof-state').textContent, 'Blocked');
    assert.deepEqual([doc.activeElement, live()], [elsewhere, null], 'focus the author moved is kept');
  });

test('Publish scrolls only as far as the answer needs or the focused result allows', async (t) => {
  const { doc, elements, check, result, publish } = await fixture(t);
  const status = elements.get('proof-status'), next = elements.get('proof-next');
  const running = check();
  result(clean(1));
  await running;
  const moves = [];
  Object.assign(doc.defaultView, {
    innerHeight: 568, getComputedStyle: () => ({ fontSize: '32px' }),
    scrollBy: ({ top }) => moves.push(top),
  });
  const request = (bottom, height) => {
    moves.length = 0;
    status.getBoundingClientRect = () => ({ top: bottom - 936, bottom });
    next.getBoundingClientRect = () => ({ top: bottom + 104, bottom: bottom + 104 + height });
    publish();
    assert.equal(doc.activeElement, status);
    return bottom - moves.reduce((sum, by) => sum + by, 0);
  };
  assert.equal(request(224, 432), 96, 'a long answer leaves three rem of the focused result');
  assert.equal(request(424, 144), 288, 'a shorter answer fits whole with its one rem margin');
  assert.equal(request(180, 144), 180, 'both already in view');
  assert.equal(request(-20, 432), 96, 'an offscreen result comes back into view');
});
