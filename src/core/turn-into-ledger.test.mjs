import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectBlock, resolveBlockValue } from '../model/binding.js';
import { lossLedger } from '../model/loss-ledger.js';
import { liveReaderBlock } from '../model/reader-words.js';
import { applyBlockBinding } from '../ops/block-binding.js';
import { normalizePaste, serializeClipboard } from './clipboard.js';
import { readPageShape } from './page-shape.js';
import { createSession } from './session.js';
import { planShellCommand } from './shell-commands.js';
import { auditSurfaceParity } from './surface-parity.js';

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

test('a stored rich-text block reads live text or its fallback without replacing local content', () => {
  const block = { id: 'b', type: 'rich-text', content: { blocks: [{ type: 'text', text: 'Local' }] } };
  const section = { id: 's1', type: /** @type {const} */ ('section'), blocks: [block], layout: layout() };
  const binding = { field: 'title', mode: /** @type {const} */ ('text'), fallback: 'Fallback' };
  const stored = applyBlockBinding(section, { op: 'set-block-binding', id: 'b', ...binding }).section;
  const { page, findings } = readPageShape({ id: 'p', rev: 'r1', draft: false, updatedAt: null,
    sections: [stored], fields: schema().fields, readingOrder: ['b'] });
  assert.deepEqual(findings, []);
  assert.ok(page);
  const saved = page.sections[0].blocks[0];
  const doc = { title: 'Live' };
  assert.equal(resolveBlockValue(saved, doc), 'Live');
  assert.deepEqual(projectBlock(saved, doc), { ...block, binding, content: 'Live', text: 'Live' });
  assert.equal(liveReaderBlock(saved, page.fields)?.text, 'Fallback');
  assert.deepEqual(saved, { ...block, binding });
});

for (const type of ['paragraph', 'text']) {
  test(`${type} turns into rich-text with its text or rich binding intact and undoes in one step`, () => {
    const fields = schema();
    fields.fields[0].type = type === 'text' ? 'text' : 'string';
    fields.fields.push({ name: 'body', title: 'Body', type: 'portableDoc' });
    const body = { blocks: [{ type: 'text', text: 'Rich words' }] };
    for (const binding of /** @type {const} */ ([
      { field: 'title', mode: 'text', fallback: 'Fallback' }, { field: 'title' },
      { field: 'body', mode: 'rich', fallback: 'Rich fallback' },
    ])) {
      const block = { id: 'b', type, text: 'Local', content: { blocks: [] }, align: 'start', binding };
      const section = { id: 's1', type: /** @type {const} */ ('section'), blocks: [block], layout: layout() };
      const draft = { _rev: 'r1', type: 'page', title: 'Live', body, sections: [section] };
      const session = createSession(draft, fields);
      const map = { text: 'text', content: 'content', align: 'align' };
      const op = { op: /** @type {const} */ ('turn-into'), id: 'b', type: 'rich-text', map, drops: [] };
      assert.equal(lossLedger(type, op.type).roundTrip.exact, true);
      const write = { ifRev: 'r1', rev: 'r2' };
      assert.equal(session.applyUserOp({ ...op, drops: ['binding'] }, write).code, 'drops');
      assert.deepEqual(session.applyUserOp(op, write), { ok: true });
      const { doc } = session.getSnapshot(), saved = doc.sections[0].blocks[0];
      assert.deepEqual(saved, { ...block, type: 'rich-text' });
      assert.deepEqual(resolveBlockValue(saved, doc), binding.field === 'title' ? 'Live' : body);
      const pasted = normalizePaste(serializeClipboard([saved]), { schema: fields });
      assert.deepEqual(pasted.blocks[0].binding, binding);
      assert.equal(auditSurfaceParity(section, 'mail', doc.sections[0], { schema: fields }).ok, true);
      assert.deepEqual(session.undo({ ifRev: 'r2', rev: 'r3' }), { ok: true });
      assert.deepEqual(session.getSnapshot().doc, { ...draft, _rev: 'r3' });
    }
  });
}

test('quote to paragraph previews attribution and citation loss before any edit', () => {
  const quote = { id: 'q', type: 'quote', text: 'Words', attribution: 'Source', cite: '/source' };
  const section = { id: 's1', type: /** @type {const} */ ('section'), blocks: [quote], layout: layout() };
  const context = { section, selection: { section: 's1', ids: ['q'] }, doc: { _rev: 'r1' }, schema: schema() };
  const plan = planShellCommand('page-builder', 'web', context, { id: 'turn-into' },
    { type: 'paragraph', map: { text: 'text' } });
  if (!plan.ok || plan.intent.kind !== 'preview-turn-into') throw new Error('expected a turn-into preview');
  assert.deepEqual(plan.intent.ledger.dropped, ['attribution', 'cite']);
  assert.deepEqual(plan.intent.op.drops, plan.intent.ledger.dropped);
  assert.equal(plan.intent.requiresConfirmation, true);
});
