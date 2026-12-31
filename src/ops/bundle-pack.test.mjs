import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { diffTier1Bundles, packTier1Bundle, verifyTier1Bundle } from './bundle-pack.js';
import { renderMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';
import { renderTuiFrame } from './tui-render.js';
import { transformWebToTui } from './tui-transform.js';

/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'page', fields: [
  { name: 'intro.title', type: 'string', title: 'Title' },
  { name: 'count', type: 'number', title: 'Count' },
  { name: 'visible', type: 'boolean', title: 'Visible' },
] };
const section = {
  type: 'section', id: 'intro', _rev: 'rev-7', fields: { intro: { title: 'L’été 🪁' }, count: 0, visible: false },
  blocks: [
    { type: 'heading', id: 'title', binding: { field: 'intro.title', fallback: 'Draft title' } },
    { type: 'text', id: 'details', intent: { boundFieldRefs: ['visible', 'count'] }, text: 'Read on' },
  ],
};
const fields = [
  { blockId: 'title', field: 'intro.title' }, { blockId: 'details', field: 'visible' },
  { blockId: 'details', field: 'count' },
];
const artifact = (surface, payload, refs = fields) => ({
  payload, fields: refs, parity: { surface, ok: true, issues: [] },
});
const options = () => ({ schema, surfaces: {
  web: { checkpoint: artifact('web', { 2: 'second', 10: 'tenth', html: '<h2>L’été 🪁</h2>' }) },
  email: { checkpoint: artifact('email', '<table><tr><td>L’été 🪁</td></tr></table>') },
  tui: { checkpoint: artifact('tui', 'L’été 🪁\nRead on') },
} });
const bundle = () => packTier1Bundle(section, options());
const keyOrder = (value) => Array.isArray(value) ? value.map(keyOrder) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, keyOrder(child)])) : value;

function independentHash(data) {
  const keys = new Set();
  JSON.stringify(data, (_key, value) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.keys(value).forEach((key) => keys.add(key));
    return value;
  });
  return 'sha256:' + createHash('sha256').update(JSON.stringify(data, [...keys].sort())).digest('hex');
}

function restamp(value) {
  const { digest: _digest, ...body } = value;
  return { ...body, digest: independentHash(body) };
}

test('ships complete checkpoints with inventory, revision pins, and a canonical SHA-256 digest', () => {
  const data = JSON.parse(JSON.stringify(bundle()));
  assert.deepEqual(Object.keys(data.surfaces), ['web', 'email', 'tui']);
  assert.deepEqual(data, restamp(data));
  assert.deepEqual(data.bindings.map(({ blockId, field, status }) => [blockId, field, status]), [
    ['details', 'count', 'resolved'], ['details', 'visible', 'resolved'], ['title', 'intro.title', 'resolved'],
  ]);
  const sourceHash = independentHash(data.source);
  for (const [surface, entry] of Object.entries(data.surfaces)) {
    assert.deepEqual(entry.provenance, {
      stage: 1, revision: 'rev-7', checkpointHash: independentHash([sourceHash, surface, entry.checkpoint]),
    });
  }
  assert.deepEqual(verifyTier1Bundle(data), {
    ok: true, reasons: [], digestMatch: true,
    surfaceSummary: ['web', 'email', 'tui'].map((surface) => ({ surface, stage: 1, pinned: true, parity: true })),
  });
});

test('canonicalizes mail keys and parity tags while preserving payloads and reading order', () => {
  const aliases = keyOrder(options());
  aliases.surfaces.mail = aliases.surfaces.email;
  delete aliases.surfaces.email;
  aliases.surfaces.mail.checkpoint.parity.surface = 'mail';
  for (const entry of Object.values(aliases.surfaces)) entry.checkpoint.fields.reverse();
  const base = bundle();
  assert.equal(JSON.stringify(packTier1Bundle(keyOrder(section), aliases)), JSON.stringify(base));
  const legacy = keyOrder(base);
  legacy.surfaces.mail = legacy.surfaces.email;
  delete legacy.surfaces.email;
  legacy.surfaces.mail.checkpoint.parity.surface = 'mail';
  assert.equal(verifyTier1Bundle(legacy).ok, true);
  assert.deepEqual(diffTier1Bundles(base, legacy), {
    surfaces: { added: [], removed: [], changed: [] }, bindings: { added: [], removed: [], changed: [] },
    stageTransitions: [], digestChanged: false,
  });
  aliases.surfaces.email = aliases.surfaces.mail;
  assert.throws(() => packTier1Bundle(section, aliases), /supply email or mail once/);
  const reordered = packTier1Bundle({ ...section, blocks: section.blocks.toReversed() }, options());
  assert.notEqual(reordered.digest, base.digest);
});

test('copies payloads and never reads JSON accessors, and refuses cyclic input', () => {
  const authored = structuredClone(section), settings = structuredClone(options());
  const data = packTier1Bundle(authored, settings);
  authored.fields.intro.title = 'Edited';
  settings.surfaces.email.checkpoint.payload = 'Edited';
  assert.deepEqual(data, bundle());
  let invoked = false;
  const invalid = { ...data, get digest() { invoked = true; return data.digest; } };
  assert.equal(verifyTier1Bundle(invalid).ok, false);
  assert.equal(invoked, false);
  const cyclic = { ...section, loop: null };
  cyclic.loop = cyclic;
  assert.throws(() => packTier1Bundle(cyclic), /acyclic JSON/);
  assert.equal(verifyTier1Bundle(null).digestMatch, false);
});

test('verifies schema, surface completeness, payload, parity tag, findings and field coverage independently', () => {
  for (const [mutate, reason] of /** @type {const} */ ([
    [(data) => { data.version = 2; }, 'bundle-schema'],
    [(data) => { data.source.section = []; }, 'source-schema'],
    [(data) => { delete data.surfaces.email; }, 'email:missing'],
    [(data) => { data.surfaces.email.checkpoint.payload = ''; }, 'email:parity'],
    [(data) => { data.surfaces.email.checkpoint.parity.ok = false; }, 'email:parity'],
    [(data) => { data.surfaces.email.checkpoint.parity.surface = 'web'; }, 'email:parity'],
    [(data) => { data.surfaces.email.checkpoint.parity.issues.push({ code: 'order' }); }, 'email:parity'],
    [(data) => { data.surfaces.email.checkpoint.fields.pop(); }, 'email:parity'],
    [(data) => { data.surfaces.email.checkpoint.fields[0].field = 'extra'; }, 'email:parity'],
  ])) {
    const data = bundle();
    mutate(data);
    const verdict = verifyTier1Bundle(restamp(data));
    assert.equal(verdict.digestMatch, true);
    assert.equal(verdict.ok, false);
    assert.ok(verdict.reasons.includes(reason), verdict.reasons.join(', '));
  }
});

test('verifies schema, surface completeness, payload and field coverage independently', () => {
  for (const [mutate, reason] of /** @type {const} */ ([
    [(data) => { data.version = 2; }, 'bundle-schema'],
    [(data) => { data.source.section = []; }, 'source-schema'],
    [(data) => { delete data.surfaces.email; }, 'email:missing'],
    [(data) => { data.surfaces.email.checkpoint.payload = ''; }, 'email:parity'],
    [(data) => { data.surfaces.email.checkpoint.fields.pop(); }, 'email:parity'],
  ])) {
    const data = bundle();
    mutate(data);
    const verdict = verifyTier1Bundle(restamp(data));
    assert.equal(verdict.digestMatch, true);
    assert.equal(verdict.ok, false);
    assert.ok(verdict.reasons.includes(reason), verdict.reasons.join(', '));
  }
});

test('keeps the Stage 1 checkpoint pinned when Stage 2 is selected and validates both reports', () => {
  const settings = options();
  settings.surfaces.email.candidate = artifact('mail', '<table><tr><td>Second edition</td></tr></table>');
  const base = bundle(), next = packTier1Bundle(section, settings);
  assert.equal(verifyTier1Bundle(next).ok, true);
  assert.equal(next.surfaces.email.stage, 2);
  assert.deepEqual(next.surfaces.email.provenance, base.surfaces.email.provenance);
  assert.deepEqual(diffTier1Bundles(base, next), {
    surfaces: { added: [], removed: [], changed: ['email'] }, bindings: { added: [], removed: [], changed: [] },
    stageTransitions: [{ surface: 'email', from: 1, to: 2 }], digestChanged: true,
  });
  assert.deepEqual(diffTier1Bundles(next, base).stageTransitions, [{ surface: 'email', from: 2, to: 1 }]);
  for (const mutate of [
    (data) => { data.surfaces.email.provenance.revision = 'old'; },
    (data) => { data.source.section.blocks.reverse(); },
    (data) => { data.surfaces.email.provenance.stage = 2; },
    (data) => { data.surfaces.email.stage = 3; },
  ]) {
    const data = structuredClone(next);
    mutate(data);
    const verdict = verifyTier1Bundle(restamp(data));
    assert.equal(verdict.digestMatch, true);
    assert.ok(verdict.reasons.includes('email:provenance'));
  }
  const staleRevision = packTier1Bundle(section, { ...settings, revision: 'rev-6' });
  assert.ok(verifyTier1Bundle(staleRevision).reasons.includes('source-revision'));
  const tampered = structuredClone(next);
  tampered.surfaces.email.candidate.payload = 'Changed after packaging';
  assert.equal(verifyTier1Bundle(tampered).digestMatch, false);
  tampered.surfaces.email.candidate.parity.ok = false;
  assert.ok(verifyTier1Bundle(restamp(tampered)).reasons.includes('email:parity'));
});

test('classifies nested missing and stale bindings even with fallback or intent coverage', () => {
  const authored = {
    ...section, fields: { intro: { title: null }, count: 'zero', visible: false },
    blocks: [{ id: 'nested', type: 'section', blocks: [
      ...section.blocks, { type: 'text', id: 'deleted', binding: { field: 'former.title' } },
    ] }],
  };
  const data = packTier1Bundle(authored, options());
  assert.deepEqual(data.bindings.map(({ field, status }) => [field, status]), [
    ['former.title', 'stale'], ['count', 'stale'], ['visible', 'resolved'], ['intro.title', 'missing'],
  ]);
  const verdict = verifyTier1Bundle(data);
  assert.equal(verdict.digestMatch, true);
  assert.ok(verdict.reasons.includes('binding-unresolved'));
  data.bindings = data.bindings.filter(({ status }) => status === 'resolved');
  assert.ok(verifyTier1Bundle(restamp(data)).reasons.includes('binding-inventory'));
});

test('diffs additions, removals and value edits with stable surface and binding identifiers', () => {
  const baseOptions = options(), nextOptions = options();
  delete baseOptions.surfaces.tui;
  delete nextOptions.surfaces.email;
  const nextSection = {
    ...section, fields: { ...section.fields, intro: { title: 'New title' } },
    blocks: [section.blocks[0], { ...section.blocks[1], intent: { boundFieldRefs: ['count'] } },
      { type: 'text', id: 'summary', intent: { boundFieldRefs: ['visible'] } }],
  };
  assert.deepEqual(diffTier1Bundles(packTier1Bundle(section, baseOptions), packTier1Bundle(nextSection, nextOptions)), {
    surfaces: { added: ['tui'], removed: ['email'], changed: ['web'] },
    bindings: {
      added: [['summary', 'visible']], removed: [['details', 'visible']], changed: [['title', 'intro.title']],
    },
    stageTransitions: [], digestChanged: true,
  });
  const edited = structuredClone(section);
  edited.blocks[0].binding.fallback = 'Revised fallback';
  assert.deepEqual(diffTier1Bundles(bundle(), packTier1Bundle(edited, options())).bindings.changed,
    [['title', 'intro.title']]);
});

test('packages outputs from the headless Mail and TUI renderers as portable payloads', () => {
  const source = /** @type {const} */ ({ type: 'section', id: 'sample', _rev: 'rev-1' });
  const authored = { ...source, blocks: [{ id: 'copy', type: 'heading', heading: 'Open the park' }] };
  const mail = transformWebToMail(authored);
  const tui = transformWebToTui(authored);
  const html = renderMailHtml(mail.chunks.flatMap(({ nodes }) => nodes));
  const frame = renderTuiFrame(tui.nodes);
  const data = packTier1Bundle(authored, { surfaces: {
    web: { checkpoint: artifact('web', authored, []) },
    mail: { checkpoint: artifact('mail', html, []) },
    tui: { checkpoint: artifact('tui', frame, []) },
  } });
  assert.equal(verifyTier1Bundle(data).ok, true);
  assert.match(data.surfaces.email.checkpoint.payload, /Open the park/);
  assert.match(data.surfaces.tui.checkpoint.payload, /Open the park/);
});
