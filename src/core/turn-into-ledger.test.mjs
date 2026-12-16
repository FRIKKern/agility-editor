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

test('the turn-into preview carries the block ledger: what the map keeps, the exact drops, the declared ledger', () => {
  const blocks = [{ id: 'h1', type: 'heading', heading: 'Welcome', level: 2 }];
  const section = { id: 's1', type: /** @type {const} */ ('section'), blocks, layout: layout() };
  const context = { section, selection: { section: 's1', ids: ['h1'] }, doc: { _rev: 'r1' }, schema: schema() };
  const result = planShellCommand('page-builder', 'web', context, { id: 'turn-into' },
    { type: 'paragraph', map: { heading: 'text' } });
  assert.equal(result.ok, true);
  if (!result.ok || result.intent.kind !== 'preview-turn-into') throw new Error('expected a turn-into preview');
  const { op, ledger } = result.intent;
  assert.deepEqual(op.drops, ['level']);
  assert.equal(result.intent.requiresConfirmation, true);
  assert.deepEqual(ledger, {
    version: 1, from: 'heading', to: 'paragraph', mapped: [{ from: 'heading', to: 'text' }], kept: ['heading'],
    dropped: ['level'], declared: lossLedger('heading', 'paragraph'), signoff: { status: 'unsigned', signer: 'owner' },
  });
  assert.deepEqual(ledger.dropped, op.drops);
  assert.notStrictEqual(ledger.dropped, op.drops);
  assert.ok(ledger.declared.dropped.includes('heading'), 'the contracts alone would drop the heading');
  assert.equal(ledger.declared.roundTrip.exact, false);
});

test('an unmapped preview reports every stored field as dropped, and the confirm flag follows the drops', () => {
  const preview = (/** @type {any} */ block, /** @type {string} */ type, /** @type {any} */ map) => {
    const section = { id: 's1', type: /** @type {const} */ ('section'), blocks: [block], layout: layout() };
    const context = { section, selection: { section: 's1', ids: [block.id] }, doc: { _rev: 'r1' }, schema: schema() };
    return planShellCommand('page-builder', 'web', context, { id: 'turn-into' }, { type, map });
  };
  const intent = (/** @type {ReturnType<typeof preview>} */ result) => {
    if (!result.ok || result.intent.kind !== 'preview-turn-into') throw new Error('expected a turn-into preview');
    return result.intent;
  };
  const heading = { id: 'h1', type: 'heading', heading: 'Welcome', level: 2 };
  const bare = intent(preview(heading, 'paragraph', {}));
  assert.deepEqual([bare.ledger.mapped, bare.ledger.kept, bare.ledger.dropped], [[], [], ['heading', 'level']]);
  assert.deepEqual(bare.ledger.dropped, bare.op.drops);
  const paragraph = { id: 'p1', type: 'paragraph', text: 'Welcome', align: 'center' };
  const whole = intent(preview(paragraph, 'heading', { text: 'heading', align: 'align' }));
  assert.deepEqual(whole.ledger.mapped, [{ from: 'align', to: 'align' }, { from: 'text', to: 'heading' }]);
  assert.deepEqual([whole.ledger.kept, whole.ledger.dropped, whole.op.drops], [['align', 'text'], [], []]);
  assert.equal(whole.requiresConfirmation, false);
  assert.deepEqual(preview(heading, 'paragraph', JSON.parse('{"__proto__":"text"}')), { ok: false, reason: 'map',
    message: 'map needs a safe source and a unique path declared by the target' });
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
