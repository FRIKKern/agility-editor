import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lossLedger } from '../model/loss-ledger.js';
import { createSession } from './session.js';
import { planShellCommand } from './shell-commands.js';

const layout = () => ({
  mode: /** @type {const} */ ('place'), grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true } }, relations: [],
});
/** @returns {import('../model/binding.js').DocSchema} */
const schema = () => ({ type: 'page', fields: [{ name: 'title', title: 'Title', type: 'string' }] });

test('the turn-into preview carries the declared loss ledger of the two contracts', () => {
  const blocks = [{ id: 'h1', type: 'heading', heading: 'Welcome', level: 2 }];
  const section = { id: 's1', type: /** @type {const} */ ('section'), blocks, layout: layout() };
  const context = { section, selection: { section: 's1', ids: ['h1'] }, doc: { _rev: 'r1' }, schema: schema() };
  const result = planShellCommand('page-builder', 'web', context, { id: 'turn-into' },
    { type: 'paragraph', map: { heading: 'text' } });
  assert.equal(result.ok, true);
  if (!result.ok || result.intent.kind !== 'preview-turn-into') throw new Error('expected a turn-into preview');
  assert.deepEqual(result.intent.op.drops, ['level']);
  assert.strictEqual(result.intent.ledger.from, 'heading');
  assert.deepEqual(result.intent.ledger, lossLedger('heading', 'paragraph'));
  assert.equal(result.intent.ledger.roundTrip.exact, false);
});

test('a session turns a catalog type into another and one undo brings the stored block back', () => {
  const quote = { id: 'q1', type: 'pullquote', text: 'Small stones, long shore.', mood: 'calm' };
  const draft = { _rev: 'r1', type: 'page', title: 'Shore',
    sections: [{ id: 's1', type: /** @type {const} */ ('section'), blocks: [quote], layout: layout() }] };
  const session = createSession(draft, schema());
  const op = { op: /** @type {const} */ ('turn-into'), id: 'q1', type: 'quote', map: { text: 'text' } };
  assert.equal(session.applyUserOp({ ...op, drops: [] }, { ifRev: 'r1', rev: 'r2' }).code, 'drops');
  assert.deepEqual(session.applyUserOp({ ...op, drops: ['mood'] }, { ifRev: 'r1', rev: 'r2' }), { ok: true });
  assert.deepEqual(session.getSnapshot().doc.sections[0].blocks,
    [{ id: 'q1', type: 'quote', text: 'Small stones, long shore.' }]);
  assert.deepEqual(lossLedger('pullquote', 'quote').dropped, []);
  assert.deepEqual(session.undo({ ifRev: 'r2', rev: 'r3' }), { ok: true });
  assert.deepEqual(session.getSnapshot().doc.sections[0].blocks, [quote]);
});
