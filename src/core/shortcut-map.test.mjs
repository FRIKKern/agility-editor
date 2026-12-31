import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planShellCommand, resolveShellCommands } from './shell-commands.js';
import { detectShortcutConflicts, listProfileShortcuts, resolveShortcut } from './shortcut-map.js';

const PAGE = 'page-builder';
const EMAIL = 'email-composer';
const TUI = 'tui-workspace';
const WORD = 'word-doc';
const PALETTE = 'open-command-palette';

test('each profile lists its own palette routes and default assignments', () => {
  const expected = {
    [PAGE]: ['new-field', 'bind-field', 'unbind-field', 'turn-into', 'inspect-taste',
      'switch-surface:web', 'switch-surface:email', 'switch-surface:tui'],
    [EMAIL]: ['bind-field', 'unbind-field', 'turn-into', 'inspect-taste', 'switch-surface:email'],
    [TUI]: ['new-field', 'bind-field', 'unbind-field', 'turn-into', 'inspect-taste', 'switch-surface:tui'],
    [WORD]: ['turn-into', 'switch-surface:web'],
  };
  for (const [profileId, ids] of Object.entries(expected)) {
    const bindings = listProfileShortcuts(profileId);
    const surface = profileId === EMAIL ? 'email' : profileId === TUI ? 'tui' : 'web';
    const { commands } = resolveShellCommands(profileId, surface);
    assert.deepEqual(bindings.map((row) => row.commandId), [PALETTE, ...ids]);
    assert.deepEqual(bindings[0], { profileId, scope: 'shell', commandId: PALETTE, shortcut: 'Ctrl+K' });
    for (const row of bindings.slice(1)) {
      const existing = commands.find((command) => command.id === row.commandId);
      assert.equal(row.shortcut?.toLowerCase() ?? null, existing.shortcut);
    }
    assert.deepEqual(detectShortcutConflicts(bindings), []);
  }
  assert.deepEqual(listProfileShortcuts(WORD, { scope: 'editor' }).map((row) => row.commandId), ['turn-into']);
});

test('Mod is platform-specific and typed chords and snapshots use one canonical modifier order', () => {
  for (const profileId of [PAGE, EMAIL, TUI, WORD]) {
    assert.equal(resolveShortcut(profileId, 'Mod+K', { platform: 'darwin' })?.shortcut, 'Meta+K');
    assert.equal(resolveShortcut(profileId, { key: 'k', metaKey: true }, { platform: 'macOS' })?.commandId, PALETTE);
    assert.equal(resolveShortcut(profileId, { key: 'k', ctrlKey: true }, { platform: 'macOS' }), null);
    for (const platform of ['linux', 'windows', 'win32']) {
      assert.equal(resolveShortcut(profileId, 'Control+k', { platform })?.shortcut, 'Ctrl+K');
      assert.equal(resolveShortcut(profileId, { key: 'K', ctrlKey: true }, { platform })?.commandId, PALETTE);
    }
  }
  const options = { platform: 'mac', shortcuts: { [PALETTE]: ' SHIFT + Mod + control + OPTION + arrowleft ' } };
  const trigger = { key: 'ArrowLeft', ctrlKey: true, altKey: true, shiftKey: true, metaKey: true };
  assert.equal(resolveShortcut(PAGE, trigger, options)?.shortcut, 'Ctrl+Alt+Shift+Meta+ArrowLeft');
  assert.deepEqual(resolveShortcut(PAGE, { shortcut: 'Cmd+Shift+Alt+Ctrl+ArrowLeft' }, options),
    resolveShortcut(PAGE, trigger, options));
});

test('editor shortcuts take precedence over shell shortcuts and ambiguity prevents a keyboard route', () => {
  const shortcuts = { 'new-field': 'Control+k' };
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', { shortcuts })?.commandId, 'new-field');
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', { scope: 'shell', shortcuts })?.commandId, PALETTE);
  assert.equal(resolveShortcut(EMAIL, 'Ctrl+K', { scope: 'editor', shortcuts })?.commandId, PALETTE);
  assert.equal(resolveShortcut(PAGE, 'Alt+Shift+N', { scope: 'shell' }), null);
  assert.deepEqual(detectShortcutConflicts(listProfileShortcuts(PAGE, { shortcuts })), []);

  const conflicting = { shortcuts: { ...shortcuts, 'turn-into': 'Mod+K' } };
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', conflicting), null);
  assert.deepEqual(detectShortcutConflicts(listProfileShortcuts(PAGE, conflicting)), [{
    profileId: PAGE, scope: 'editor', shortcut: 'Ctrl+K', commandIds: ['new-field', 'turn-into'],
  }]);
  assert.equal(resolveShortcut(PAGE, { id: 'turn-into' }, conflicting)?.commandId, 'turn-into');

  const shellConflict = { shortcuts: { 'inspect-taste': 'Mod+K' } };
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', shellConflict), null);
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', { ...shellConflict, scope: 'shell' }), null);
});

test('palette selections route cleared and unassigned commands through the shell planner by id', () => {
  const options = { shortcuts: { 'turn-into': null } };
  assert.equal(resolveShortcut(PAGE, 'Alt+Shift+T', options), null);
  const turn = resolveShortcut(PAGE, { id: 'turn-into' }, { ...options, scope: 'shell' });
  assert.equal(turn?.shortcut, null);
  assert.deepEqual(planShellCommand(PAGE, 'web', {}, { id: turn.commandId }), { ok: false, reason: 'no-selection' });
  const route = resolveShortcut(PAGE, { id: 'switch-surface:tui' });
  assert.deepEqual(planShellCommand(PAGE, 'web', {}, { id: route.commandId }), {
    ok: true, intent: { kind: 'switch-surface', from: 'web', to: 'tui' },
  });
  assert.equal(resolveShortcut(EMAIL, { id: route.commandId }), null);
});

test('conflicts keep profile, scope and insertion order and group distinct commands after Mod expansion', () => {
  const binding = (profileId, scope, commandId, shortcut = 'Mod+K') => ({ profileId, scope, commandId, shortcut });
  const rows = [
    binding(PAGE, 'shell', 'first'), binding(EMAIL, 'shell', 'third'), binding(PAGE, 'editor', 'separate'),
    binding(PAGE, 'shell', 'first', 'Cmd+K'), binding(EMAIL, 'shell', 'fourth', 'Meta+K'),
    binding(PAGE, 'shell', 'second', 'Command+k'), binding(PAGE, 'editor', 'bare-ctrl', 'Ctrl+K'),
    binding(PAGE, 'shell', 'cleared', null),
  ];
  assert.deepEqual(detectShortcutConflicts(rows, { platform: 'macos' }), [
    { profileId: PAGE, scope: 'shell', shortcut: 'Meta+K', commandIds: ['first', 'second'] },
    { profileId: EMAIL, scope: 'shell', shortcut: 'Meta+K', commandIds: ['third', 'fourth'] },
  ]);
  assert.deepEqual(detectShortcutConflicts(rows, { platform: 'linux' }), [
    { profileId: PAGE, scope: 'editor', shortcut: 'Ctrl+K', commandIds: ['separate', 'bare-ctrl'] },
    { profileId: PAGE, scope: 'shell', shortcut: 'Meta+K', commandIds: ['first', 'second'] },
  ]);
});

test('malformed chords, profile ids, scopes and platform names are rejected', () => {
  const invalid = ['Ctrl++K', 'Ctrl+Shift', 'K+Ctrl', 'Mod+Ctrl+K', 'Ctrl+command+K+K', 'Alt+Unidentified', ''];
  for (const chord of invalid) {
    assert.equal(resolveShortcut(PAGE, chord), null);
    assert.throws(() => listProfileShortcuts(PAGE, { shortcuts: { [PALETTE]: chord } }), /Invalid shortcut binding/);
  }
  assert.equal(resolveShortcut(PAGE, { id: PALETTE, key: 'K' }), null);
  assert.equal(resolveShortcut(PAGE, { key: 'k', ctrlKey: 'true' }), null);
  assert.equal(resolveShortcut(PAGE, { id: '__proto__' }), null);
  assert.throws(() => listProfileShortcuts('constructor'), /Unknown shell profile/);
  assert.throws(() => listProfileShortcuts(PAGE, { scope: /** @type {never} */ ('toString') }),
    /Unknown shortcut scope/);
  assert.throws(() => listProfileShortcuts(PAGE, { platform: 'constructor' }), /Unknown shortcut platform/);
  assert.equal(resolveShortcut(PAGE, { key: '+', ctrlKey: true }, { shortcuts: { [PALETTE]: 'Mod+Plus' } })?.shortcut,
    'Ctrl+Plus');
});

test('inherited fields supply no data and own accessors are rejected without being called', () => {
  let calls = 0;
  const get = () => { calls++; return null; };
  /** @template {object} T @param {string} key @param {T} [record] @returns {T} */
  const withGetter = (key, record) => Object.defineProperty(record ?? /** @type {T} */ ({}), key, { get });
  for (const key of ['id', 'key', 'shortcut']) {
    assert.equal(resolveShortcut(PAGE, Object.create(withGetter(key))), null);
    assert.throws(() => resolveShortcut(PAGE, withGetter(key)), /own data property/);
  }
  assert.equal(resolveShortcut(PAGE, Object.assign(Object.create(withGetter('ctrlKey')), { key: 'k' })), null);
  assert.throws(() => resolveShortcut(PAGE, withGetter('ctrlKey', { key: 'k' })), /own data property/);
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', Object.create(withGetter('platform')))?.commandId, PALETTE);
  assert.throws(() => resolveShortcut(PAGE, 'Ctrl+K', withGetter('scope')), /own data property/);
  assert.throws(() => listProfileShortcuts(PAGE, withGetter('shortcuts')), /own data property/);
  assert.throws(() => listProfileShortcuts(PAGE, { shortcuts: withGetter(PALETTE) }), /own data property/);
  const inherited = Object.create(withGetter(PALETTE));
  assert.equal(resolveShortcut(PAGE, 'Ctrl+K', { shortcuts: inherited })?.commandId, PALETTE);

  const row = listProfileShortcuts(PAGE)[0];
  for (const key of ['profileId', 'scope', 'commandId', 'shortcut']) {
    assert.throws(() => detectShortcutConflicts([withGetter(key, { ...row })]), /own data property/);
    const copy = Object.assign(Object.create(withGetter(key)), Object.fromEntries(
      Object.entries(row).filter(([name]) => name !== key)));
    assert.throws(() => detectShortcutConflicts([copy]), /Unknown shell profile|Invalid shortcut binding/);
  }
  assert.throws(() => detectShortcutConflicts(withGetter('0', [row])), /own data property/);
  const sparse = Object.setPrototypeOf(new Array(1), withGetter('0', Object.create(Array.prototype)));
  assert.throws(() => detectShortcutConflicts(sparse), /Expected an own shortcut binding/);
  assert.equal(calls, 0);
});

test('routing and diagnostics freeze returned data while leaving inputs untouched', () => {
  const shortcuts = { 'turn-into': 'CTRL+K', 'new-field': 'mod+k' };
  const trigger = { key: 'K', ctrlKey: true };
  const options = { shortcuts, scope: /** @type {const} */ ('shell') };
  const route = resolveShortcut(PAGE, trigger, options);
  const bindings = listProfileShortcuts(PAGE, { shortcuts });
  const input = bindings.map((row) => ({ ...row }));
  const before = structuredClone(input);
  const conflicts = detectShortcutConflicts(input);
  assert.deepEqual(trigger, { key: 'K', ctrlKey: true });
  assert.deepEqual(shortcuts, { 'turn-into': 'CTRL+K', 'new-field': 'mod+k' });
  assert.deepEqual(input, before);
  assert.equal(Object.isFrozen(input[0]), false);
  assert.equal(Object.isFrozen(input), false);
  for (const output of [route, bindings, ...bindings, conflicts, conflicts[0], conflicts[0].commandIds]) {
    assert.equal(Object.isFrozen(output), true);
  }
});
