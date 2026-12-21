import assert from 'node:assert/strict';
import test from 'node:test';
import { bindingFinding } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import * as typed from './shell-commands.js';

// Hostile and loosely typed input is the point here, so the verbs are called untyped.
const { checkShortcutConflicts, planShellCommand, resolveShellCommands } = /** @type {Record<string, Function>} */ (
  /** @type {unknown} */ (typed));
const TYPES = ['string', 'text', 'portableDoc', 'image', 'url', 'boolean', 'number', 'date', 7];
const schema = { type: 'page', fields: TYPES.map((type, i) => ({ name: `f${i}`, type, title: `F${i}` })) };
/** @param {Record<string, unknown>} block */
const context = (block) => ({ section: { id: 's1', blocks: [block] }, selection: { section: 's1', ids: [block.id] },
  doc: { _rev: 'r7' }, schema });
const row = (/** @type {{ commands: { id: string, choices?: string[] }[] }} */ palette, /** @type {string} */ id) =>
  palette.commands.find((command) => command.id === id);

/** The choices and modes bindingFinding itself gives, as the palette gave them before.
 * @param {Record<string, unknown>} block */
function expected(block) {
  const contract = /** @type {Record<string, { bindingModes?: string[] }>} */ (
    /** @type {unknown} */ (BLOCK_CONTRACTS))[String(block.type)];
  const modes = contract?.bindingModes ?? ['text', 'rich', 'media', 'link', 'value'];
  const out = [];
  for (const { name } of schema.fields) {
    const probe = (/** @type {string} */ m) => /** @type {never} */ ({ ...block, binding: { field: name, mode: m } });
    const mode = modes.find((m) => !bindingFinding(probe(m), /** @type {never} */ (schema), 'binding'));
    if (mode) out.push([name, mode]);
  }
  return out;
}

test('bind choices and modes match bindingFinding for every block type and field type', () => {
  for (const type of [...Object.keys(BLOCK_CONTRACTS), 'text', 'rich-text', 'link', 'button', 'list']) {
    const block = { id: 'b', type };
    const palette = resolveShellCommands('page-builder', 'web', context(block));
    const want = expected(block);
    assert.deepEqual(row(palette, 'bind-field').choices, want.map(([name]) => name), type);
    for (const [field, mode] of want) {
      const result = planShellCommand('page-builder', 'web', context(block), { id: 'bind-field' }, { field });
      assert.equal(result.intent.op.mode, mode, `${type} ${field}`);
    }
  }
  const hidden = Object.defineProperty({ id: 'b' }, 'type', { value: 'heading', enumerable: false });
  assert.deepEqual(row(resolveShellCommands('page-builder', 'web', context(hidden)), 'bind-field').choices,
    expected(hidden).map(([name]) => name));
});

test('tampered built-ins never change an email-composer binding palette or intent', () => {
  const block = { id: 'hero', type: 'heading', heading: 'Welcome' };
  const run = () => ({ palette: resolveShellCommands('email-composer', 'email', context(block)),
    bind: planShellCommand('email-composer', 'email', context(block), { id: 'bind-field' }, { field: 'f1' }),
    unbind: planShellCommand('email-composer', 'email', context({ ...block, binding: { field: 'f0' } }),
      { id: 'unbind-field' }) });
  const before = run();
  assert.equal(before.bind.ok, true);
  assert.deepEqual(row(before.palette, 'bind-field').choices, ['f0', 'f1']);
  const patches = /** @type {[object, PropertyKey][]} */ ([
    [Array.prototype, 'join'], [Array.prototype, 'includes'], [Array.prototype, 'find'], [Array.prototype, 'some'],
    [Array.prototype, 'map'], [Array.prototype, 'filter'], [Array.prototype, 'reduce'], [Array.prototype, 'push'],
    [Array.prototype, Symbol.iterator], [Map.prototype, 'get'], [Map.prototype, 'has'], [Set.prototype, 'has'],
    [String.prototype, 'trim'], [String.prototype, 'split'], [RegExp.prototype, 'test'], [RegExp.prototype, 'exec'],
    [Object, 'keys'], [Object, 'hasOwn'], [Object, 'getOwnPropertyDescriptor'], [Array, 'isArray']]);
  for (const [owner, key] of patches) {
    const saved = Object.getOwnPropertyDescriptor(owner, key);
    Object.defineProperty(owner, key, { ...saved, value: () => { throw new Error(`tampered ${String(key)}`); } });
    let after;
    try { after = run(); } catch (error) { after = error; } finally { Object.defineProperty(owner, key, saved); }
    assert.deepEqual(after, before, String(key));
  }
});

test('what could not be destructured on main still throws: a null row, trigger or context', () => {
  const ctx = context({ id: 'hero', type: 'heading' });
  assert.throws(() => checkShortcutConflicts([null]), /^TypeError: Expected a command row$/);
  assert.throws(() => checkShortcutConflicts([{ id: 'a', enabled: true, shortcut: 'k' }, undefined]), TypeError);
  assert.deepEqual(checkShortcutConflicts([7, 'row']), []);
  for (const trigger of [null, undefined, 'bind-field', 7]) {
    assert.throws(() => planShellCommand('page-builder', 'web', ctx, trigger),
      /^TypeError: Expected a command trigger$/);
  }
  assert.throws(() => resolveShellCommands('page-builder', 'web', null), /^TypeError: Expected a shell context$/);
  assert.throws(() => planShellCommand('page-builder', 'web', undefined, { id: 'x' }), TypeError);
  assert.throws(() => planShellCommand('page-builder', 'web', null, { id: 'x' }), TypeError);
  assert.equal(resolveShellCommands('page-builder', 'web').commands.length, 8);
  assert.throws(() => resolveShellCommands('nope', 'web', null), RangeError);
});

test('a hidden schema.fields slot fits no binding, as bindingFinding reads only shown slots', () => {
  const block = { id: 'hero', type: 'heading' };
  const fields = [{ name: 'f0', type: 'string', title: 'F0' }, { name: 'f1', type: 'text', title: 'F1' }];
  Object.defineProperty(fields, 0, { enumerable: false });
  const hidden = { type: 'page', fields };
  const finding = (/** @type {string} */ field) => bindingFinding(
    /** @type {never} */ ({ ...block, binding: { field, mode: 'text' } }), /** @type {never} */ (hidden), 'binding');
  assert.equal(finding('f0')?.code, 'binding-field');
  assert.equal(finding('f1'), undefined);
  const ctx = () => ({ ...context(block), schema: hidden });
  const palette = resolveShellCommands('email-composer', 'email', ctx());
  assert.deepEqual(row(palette, 'bind-field').choices, ['f1']);
  assert.deepEqual(planShellCommand('email-composer', 'email', ctx(), { id: 'bind-field' }, { field: 'f0' }),
    { ok: false, reason: 'binding-field' });
  assert.equal(planShellCommand('email-composer', 'email', ctx(), { id: 'bind-field' }, { field: 'f1' }).ok, true);
});
