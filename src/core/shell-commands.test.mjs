import assert from 'node:assert/strict';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyBindingOp } from '../ops/binding.js';
import { applyFieldCreation, planFieldCreation } from '../ops/field-create.js';
import { applyTurnInto } from '../ops/turn-into.js';
import { planShellCommand, resolveShellCommands } from './shell-commands.js';
import { getShellProfile, SHELL_PROFILES } from './shell-profile.js';

/** @typedef {import('./shell-commands.js').Context} Context */
const PAGE = 'page-builder';
const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const EDITS = ['new-field', 'bind-field', 'turn-into'];
const INSPECT = 'inspect-taste';
const switchId = (target) => `switch-surface:${target}`;

/** @param {import('../model/binding.js').BindingBlock} [block] @returns {Context} */
function context(block = { type: 'heading', id: 'hero', heading: 'Welcome' }) {
  return {
    section: Object.freeze({ id: 's1', blocks: [Object.freeze(block)] }),
    selection: { section: 's1', ids: [block.id] },
    doc: Object.freeze({ _rev: 'r7', page: { title: 'Published title' } }),
    schema: { type: 'page', fields: [
      { name: 'page.title', type: 'string', title: 'Page title' },
      { name: 'destination', type: 'url', title: 'Destination' },
      { name: 'summary', type: 'text', title: 'Summary' },
    ] },
  };
}

/** @param {Context} ctx @param {string} id @param {import('./shell-commands.js').Input} [input] */
const plan = (ctx, id, input) => planShellCommand(PAGE, 'web', ctx, { id }, input);
const active = (palette) => palette.commands.filter(({ enabled }) => enabled).map(({ id }) => id);
const row = (palette, id) => palette.commands.find((command) => command.id === id);
const reason = (palette, id) => row(palette, id).disabledReason;
/** @param {Context} ctx @param {import('./shell-commands.js').Surface} [surface] */
const resolve = (ctx, surface = 'web') => resolveShellCommands(PAGE, surface, ctx);
const shortcut = (ctx, shortcut) => planShellCommand(PAGE, 'web', ctx, { shortcut });
const refusal = (reason) => ({ ok: false, reason });
const success = (/** @type {import('./shell-commands.js').Result} */ result) => {
  assert.ok(result.ok, JSON.stringify(result));
  return result.intent;
};

test('every built-in shell resolves an ordered palette on each Tier-1 surface', () => {
  const capabilities = {
    'page-builder': EDITS, 'email-composer': EDITS.slice(1), 'tui-workspace': EDITS, 'word-doc': ['turn-into'],
  };
  for (const shell of Object.values(SHELL_PROFILES)) {
    for (const surface of SURFACES) {
      const ctx = context();
      const palette = resolveShellCommands(shell, surface, ctx);
      const supported = shell.previewTargets.includes(surface);
      const edits = supported ? capabilities[shell.id] : [];
      const inspect = supported && surface !== 'web' ? [INSPECT] : [];
      const switches = shell.previewTargets.filter((target) => target !== surface).map(switchId);
      assert.deepEqual(active(palette), [...edits, ...inspect, ...switches], `${shell.id}/${surface}`);
    }
  }
});

test('custom profile restrictions and unavailable capabilities have stable diagnostics', () => {
  const base = getShellProfile(PAGE);
  const profile = { ...base, allowedBlockKinds: ['heading'],
    capabilities: { ...base.capabilities, inspector: false, fieldBinding: false } };
  const palette = resolveShellCommands(profile, 'email', context());
  assert.deepEqual(active(palette), ['switch-surface:web', 'switch-surface:tui']);
  assert.equal(reason(palette, 'bind-field'), 'field-binding-unavailable');
  assert.equal(reason(palette, INSPECT), 'inspector-unavailable');
  assert.equal(reason(palette, 'turn-into'), 'no-conversion');
  const email = resolveShellCommands('email-composer', 'email', context());
  assert.equal(reason(email, 'new-field'), 'inline-field-unavailable');
});

test('none, multiple, stale and ambiguous selections refuse scoped edits', () => {
  const ctx = context();
  const block = ctx.section.blocks[0];
  const cases = /** @type {[Context, string][]} */ ([
    [{ ...ctx, selection: null }, 'no-selection'],
    [{ ...ctx, selection: { section: 's1', ids: ['hero', 'other'] } }, 'multiple-selection'],
    [{ ...ctx, selection: { section: 's2', ids: ['hero'] } }, 'stale-selection'],
    [{ ...ctx, selection: { section: 's1', ids: ['missing'] } }, 'stale-selection'],
    [{ ...ctx, section: { id: 's1', blocks: [block, block] } }, 'stale-selection'],
  ]);
  for (const [value, code] of cases) {
    const palette = resolve(value);
    for (const id of [...EDITS, 'unbind-field']) {
      assert.equal(reason(palette, id), code);
      assert.deepEqual(plan(value, id), refusal(code));
    }
  }
});

test('read-only and unsupported blocks still permit view commands', () => {
  const ctx = context();
  for (const value of [
    { ...ctx, readOnly: true }, { ...ctx, section: { ...ctx.section, readOnly: true } },
    context({ id: 'hero', type: 'heading', readOnly: true }),
    context({ id: 'hero', type: 'heading', locked: true }),
  ]) {
    const palette = resolve(value, 'email');
    assert.equal(reason(palette, 'turn-into'), 'read-only');
    assert.deepEqual(active(palette), [INSPECT, 'switch-surface:web', 'switch-surface:tui']);
  }
  const legacy = context({ id: 'old', type: 'legacy' });
  assert.deepEqual(plan(legacy, 'turn-into'), refusal('block-kind-unavailable'));
});

test('binding choices use the block contract', () => {
  const ctx = context();
  assert.deepEqual(row(resolve(ctx), 'bind-field').choices, ['page.title', 'summary']);
  const intent = success(plan(ctx, 'bind-field', { field: 'page.title', fallback: 'Draft title' }));
  assert.equal(intent.kind, 'binding-op');
  assert.deepEqual(intent.op, { op: 'bind-field', section: 's1', id: 'hero', ifRev: 'r7',
    field: 'page.title', mode: 'text', fallback: 'Draft title' });
  const { state } = applyBindingOp({ section: ctx.section, schema: ctx.schema, doc: ctx.doc }, intent.op);
  assert.deepEqual(state.section.blocks[0].binding, { field: 'page.title', mode: 'text', fallback: 'Draft title' });
  const action = context({ id: 'link', type: 'action' });
  assert.deepEqual(row(resolve(action), 'bind-field').choices, ['destination']);
});

test('detach preserves live text and bound blocks can rebind', () => {
  const ctx = context({ id: 'hero', type: 'heading', heading: 'Local title', binding: { field: 'page.title' } });
  const palette = resolve(ctx);
  assert.equal(reason(palette, 'new-field'), 'already-bound');
  assert.deepEqual(row(palette, 'bind-field').choices, ['summary']);
  const intent = success(plan(ctx, 'unbind-field'));
  assert.equal(intent.kind, 'binding-op');
  assert.deepEqual(intent.op, { op: 'unbind-field', section: 's1', id: 'hero', ifRev: 'r7' });
  const { state } = applyBindingOp({ section: ctx.section, doc: ctx.doc, schema: ctx.schema }, intent.op);
  assert.equal(state.section.blocks[0].heading, 'Published title');
  assert.equal(state.section.blocks[0].binding, undefined);
  assert.deepEqual(plan(context(), 'unbind-field'), refusal('not-bound'));
});

test('missing schema, incompatible fields and missing seeds yield distinct diagnostics', () => {
  const ctx = context();
  assert.deepEqual(plan({ ...ctx, schema: undefined }, 'bind-field'), refusal('field-schema'));
  assert.deepEqual(plan(context({ id: 'card', type: 'cards' }), 'bind-field'), refusal('no-compatible-fields'));
  assert.deepEqual(plan({ ...ctx, doc: undefined }, 'new-field'), refusal('field-state'));
  assert.deepEqual(plan(context({ id: 'empty', type: 'image' }), 'new-field'), refusal('binding-value'));
});

test('inline creation previews a collision-free field', () => {
  const ctx = context();
  const before = structuredClone(ctx);
  const intent = success(plan(ctx, 'new-field', { newField: { label: ' Summary ' } }));
  assert.deepEqual(intent, { kind: 'create-field', target: { section: 's1', id: 'hero', ifRev: 'r7' },
    options: { label: 'Summary', type: 'text' },
    preview: { field: { name: 'summary_2', title: 'Summary', type: 'text' },
      binding: { field: 'summary_2', mode: 'text' }, initialValue: 'Welcome' } });
  assert.equal(intent.kind, 'create-field');
  const state = { section: ctx.section, schema: ctx.schema, doc: ctx.doc };
  const creation = planFieldCreation(state, intent.target.id, intent.options);
  assert.equal(applyFieldCreation(state, creation).state.doc.summary_2, 'Welcome');
  assert.deepEqual(ctx, before);
});

test('turn-into exposes allowed types and losses', () => {
  const section = createM1Page();
  const ctx = { ...context(), section, selection: { section: section.id, ids: ['h1'] } };
  const palette = resolveShellCommands('email-composer', 'email', ctx);
  assert.deepEqual(row(palette, 'turn-into').choices, ['paragraph', 'figure', 'image', 'action', 'quote', 'callout']);
  const map = { heading: 'text' };
  const intent = success(plan(ctx, 'turn-into', { type: 'paragraph', map }));
  assert.equal(intent.kind, 'preview-turn-into');
  assert.deepEqual(intent.op, { op: 'turn-into', section: 's1', id: 'h1', ifRev: 'r7',
    type: 'paragraph', map, drops: ['label', 'level'] });
  assert.equal(intent.requiresConfirmation, true);
  map.heading = 'content';
  assert.deepEqual(applyTurnInto(section, intent.op).section.blocks[0],
    { type: 'paragraph', id: 'h1', text: 'Welcome' });
  const invalid = plan(ctx, 'turn-into', { type: 'paragraph', map: { absent: 'text' } });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.reason, 'map');
});

test('lossless conversions need no confirmation', () => {
  const ctx = { ...context({ id: 'hero', type: 'heading', text: 'Welcome' }), doc: undefined };
  const intent = success(plan(ctx, 'turn-into', { type: 'quote', map: { text: 'text' } }));
  assert.equal(intent.kind, 'preview-turn-into');
  assert.equal(intent.requiresConfirmation, false);
});

test('taste inspection goes both ways on Email and TUI and references Web', () => {
  for (const surface of /** @type {const} */ (['email', 'tui'])) {
    for (const stage of /** @type {const} */ ([1, 2])) {
      const result = planShellCommand(PAGE, surface, { tasteStage: stage }, { id: INSPECT });
      assert.deepEqual(success(result), { kind: INSPECT, referenceSurface: 'web', surface,
        fromStage: stage, toStage: 3 - stage });
    }
  }
});

test('surface switches allow recovery from an unavailable active surface', () => {
  for (const [i, from] of SURFACES.entries()) {
    const to = SURFACES[(i + 1) % SURFACES.length];
    assert.deepEqual(success(planShellCommand(PAGE, from, {}, { id: switchId(to) })),
      { kind: 'switch-surface', from, to });
  }
  assert.deepEqual(success(planShellCommand('email-composer', 'web', {}, { id: 'switch-surface:email' })),
    { kind: 'switch-surface', from: 'web', to: 'email' });
  assert.deepEqual(plan({}, 'switch-surface:web'), refusal('already-on-surface'));
});

test('shortcut conflicts count only enabled commands', () => {
  const ctx = { ...context(), shortcuts: { 'new-field': ' SHIFT + Control + K ', 'turn-into': 'Ctrl+Shift+k',
    [INSPECT]: 'ctrl+shift+K' } };
  assert.deepEqual(resolve(ctx).shortcutConflicts,
    [{ shortcut: 'ctrl+shift+k', commandIds: ['new-field', 'turn-into'] }]);
  assert.deepEqual(shortcut(ctx, 'shift+CTRL+k'), refusal('shortcut-conflict'));
  assert.equal(success(plan(ctx, 'new-field')).kind, 'create-field');
  assert.deepEqual(resolve(ctx, 'email').shortcutConflicts[0].commandIds,
    ['new-field', 'turn-into', INSPECT]);
});

test('shortcut routing skips disabled rows and reports invalid and cleared chords', () => {
  const ctx = { ...context(), shortcuts: { 'new-field': 'cmd+k', 'turn-into': null,
    [INSPECT]: 'command+K', 'switch-surface:web': 'Ctrl+Control+W' } };
  const palette = resolve(ctx);
  assert.deepEqual(palette.shortcutConflicts, []);
  assert.deepEqual(palette.shortcutDiagnostics, [{ commandId: 'switch-surface:web', reason: 'invalid-shortcut' }]);
  assert.equal(success(shortcut(ctx, 'Meta+K')).kind, 'create-field');
  assert.deepEqual(shortcut(ctx, 'alt+shift+t'), refusal('unassigned-shortcut'));
  assert.deepEqual(shortcut(ctx, 'Ctrl++W'), refusal('invalid-shortcut'));
});
