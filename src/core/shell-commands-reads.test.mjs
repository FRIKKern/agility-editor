import assert from 'node:assert/strict';
import test from 'node:test';
import * as typed from './shell-commands.js';

// Hostile and loosely typed input is the point here, so the verbs are called untyped.
const { checkShortcutConflicts, planShellCommand, resolveShellCommands } = /** @type {Record<string, Function>} */ (
  /** @type {unknown} */ (typed));
const PAGE = 'page-builder';
const context = () => ({
  section: { id: 's1', blocks: [{ id: 'hero', type: 'heading', heading: 'Welcome' }] },
  selection: { section: 's1', ids: ['hero'] },
  doc: { _rev: 'r7', page: { title: 'Published title' } },
  schema: { type: 'page', fields: [{ name: 'page.title', type: 'string', title: 'Page title' },
    { name: 'summary', type: 'text', title: 'Summary' }] },
  shortcuts: { 'turn-into': 'Ctrl+Shift+K', 'inspect-taste': 'ctrl+shift+k' },
});
const palette = (/** @type {unknown} */ ctx, surface = 'web') => resolveShellCommands(PAGE, surface, ctx);
const plan = (/** @type {unknown} */ ctx, /** @type {unknown} */ trigger, /** @type {unknown} */ input) =>
  planShellCommand(PAGE, 'web', ctx, trigger, input);
const BIND = { id: 'bind-field' }, TURN = { id: 'turn-into' }, NEW = { id: 'new-field' };
const clean = () => ({ palette: palette(context(), 'email'), bind: plan(context(), BIND, { field: 'summary' }),
  turn: plan(context(), TURN, { type: 'paragraph', map: { heading: 'text' } }), create: plan(context(), NEW),
  key: plan(context(), { shortcut: 'alt+shift+t' }, { type: 'quote' }) });

/** @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => unknown} read */
function lured(proto, key, value, read) {
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try { return read(); } finally { delete proto[key]; }
}

test('a key planted on Object.prototype never reaches a reason, a choice or an intent', () => {
  const before = clean();
  const lures = { section: { id: 's1', blocks: [] }, selection: null, ids: ['x', 'y'], readOnly: true,
    locked: true, shortcuts: { 'new-field': 'k' }, choices: ['planted'],
    tasteStage: 3, id: 'planted', newField: { label: '' }, map: { label: 'text' }, field: 'summary',
    fallback: 7, _rev: 'planted', inspector: false, fieldBinding: false, fields: [], bindingModes: [] };
  for (const [key, value] of Object.entries(lures))
    assert.deepEqual(lured(Object.prototype, key, value, clean), before, key);
});
