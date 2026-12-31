// M6: declarative third-party compositions pass admission when they keep the catalogue's rules and land as valid
// sections through instantiateTemplate; invalid ones are refused with findings that say where and why.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { admitBlockTemplate, COMPOSITIONS } from './block-template-catalog.js';
import { instantiateTemplate } from './block-templates.js';
import { admitComposition, isAdmittedComposition } from './composition-admission.js';

const draft = () => ({ section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } });

/** Four compositions a third party might ship, written as plain data. */
const THIRD_PARTY = [
  { id: 'quote-card', title: 'Quote card', members: [
    { key: 'quote', block: { type: 'quote', text: 'Shapes are kind to small screens.', attribution: '' },
      wide: [1, 1, 2, 15] },
    { key: 'source', block: { type: 'action', label: 'Read the source', href: '/notes' }, wide: [2, 1, 3, 9] },
  ] },
  { id: 'feature-trio', title: 'Feature trio', priority: 'high', members: ['one', 'two', 'three'].map((key, i) => ({
    key, block: { type: 'callout', title: '', text: `Feature ${key}.` }, wide: [1, 1 + i * 8, 2, 9 + i * 8],
  })) },
  { id: 'media-split', title: 'Media split', members: [
    { key: 'title', block: { type: 'heading', heading: 'Media split', level: 2 }, wide: [1, 1, 2, 11] },
    { key: 'body', block: { type: 'paragraph', text: 'Words beside a picture.' }, wide: [2, 1, 3, 11] },
    { key: 'media', block: { type: 'figure', caption: '', tone: 'quiet' }, wide: [1, 12, 4, 23] },
  ] },
  { id: 'faq-list', title: 'Questions', group: 'basics', members: [
    { key: 'items', block: { type: 'list', items: ['Who is it for?', 'What does it cost?'] }, wide: [1, 1, 2, 17] },
  ] },
];

test('four third-party compositions are admitted and land as valid sections', () => {
  for (const input of THIRD_PARTY) {
    const result = admitBlockTemplate(structuredClone(input));
    assert.equal(result.ok, true, `${input.id}: ${JSON.stringify(result)}`);
    if (!result.ok) continue;
    const { composition } = result;
    assert.ok(isAdmittedComposition(composition));
    assert.ok(Object.isFrozen(composition) && Object.isFrozen(composition.members[0].block));
    assert.deepEqual(composition.stems, input.members.map(({ key }) => `${input.id}-${key}`));
    assert.deepEqual(composition.members.map(({ block }) => Object.keys(block)),
      input.members.map(({ block }) => Object.keys(block)), 'fields keep the order they were written in');
    const plan = instantiateTemplate(composition, draft());
    assert.deepEqual(validateSection(plan.state.section), [], input.id);
    assert.equal(plan.blockIds.length, input.members.length);
    assert.equal(plan.label, `Inserted ${input.title}`);
  }
});

test('the built-in catalogue comes in through the same door', () => {
  assert.equal(COMPOSITIONS.length, 13);
  for (const composition of COMPOSITIONS) assert.ok(isAdmittedComposition(composition), composition.metadata.id);
  for (const { metadata: { id, title, priority, group }, members } of COMPOSITIONS) {
    const full = admitComposition(structuredClone({ id, title, priority, group, members }));
    assert.equal(full.ok, true, `${id} under the full rules: ${JSON.stringify(full)}`);
  }
  const hero = admitBlockTemplate({ ...THIRD_PARTY[0], id: 'hero' });
  assert.deepEqual(hero.ok === false && hero.findings.map((f) => f.code), ['id-taken']);
});

test('a look-alike that admission did not make is not a template', () => {
  const result = admitComposition(THIRD_PARTY[3]);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const copy = structuredClone(result.composition);
  assert.equal(isAdmittedComposition(copy), false);
  assert.throws(() => instantiateTemplate(/** @type {any} */ (copy), draft()), { code: 'template' });
});

/** @param {(input: any) => void} change */
function variant(change) {
  const input = structuredClone(THIRD_PARTY[2]);
  change(input);
  return input;
}

test('no caller can turn the field rule off: admission takes no option for it', () => {
  const unsafe = { id: 'unsafe-link', title: 'Unsafe link', members: [
    { key: 'go', block: { type: 'action', label: 'Go', href: 'javascript:0' }, wide: [1, 1, 2, 9] },
  ] };
  const fieldFinding = [['block-field', 'composition.members.0.block.href']];
  const codes = (/** @type {any} */ result) => result.ok ? [] : result.findings.map((f) => [f.code, f.path]);
  assert.deepEqual(codes(admitComposition(unsafe)), fieldFinding);
  assert.deepEqual(codes(admitBlockTemplate(unsafe)), fieldFinding);
  /** @type {any[]} */ const asks = [{ fields: false }, { fields: 0 }, { taken: [], fields: false },
    Object.create({ fields: false }), { get fields() { return false; } }];
  for (const options of asks) assert.deepEqual(codes(admitComposition(unsafe, options)), fieldFinding);
  assert.equal(COMPOSITIONS.length > 0 && COMPOSITIONS.every(isAdmittedComposition), true);
});

test('admission exports no other door, even to a caller that loads it before the catalogue', () => {
  // A fresh process loads admission first, calls it, then loads the catalogue: the only doors hold every rule.
  const at = (/** @type {string} */ name) => JSON.stringify(fileURLToPath(new URL(name, import.meta.url)));
  const script = `
    const admission = require(${at('./composition-admission.js')});
    const unsafe = { id: 'early', title: 'Early', members: [
      { key: 'go', block: { type: 'action', label: 'Go', href: 'javascript:0' }, wide: [1, 1, 2, 9] }] };
    const early = [{}, { fields: false }].map((options) => admission.admitComposition(unsafe, options).ok);
    const catalogue = require(${at('./block-template-catalog.js')});
    console.log(JSON.stringify({ exports: Object.keys(admission).sort(), early,
      builtIns: catalogue.COMPOSITIONS.length, late: catalogue.admitBlockTemplate(unsafe).ok }));`;
  const out = execFileSync(process.execPath, ['--no-warnings', '-e', script], { encoding: 'utf8' });
  const builtIns = COMPOSITIONS.length;
  assert.deepEqual(JSON.parse(out), { exports: ['admitComposition', 'isAdmittedComposition'], early: [false, false],
    builtIns, late: false });
});

test('in a sandbox like the embed packager\'s, built-ins and plain links pass, and unsafe links do not', () => {
  // No URL, and a structuredClone whose copies come from another realm, as runInNewContext gives the bundle.
  const foreign = (/** @type {unknown} */ value) =>
    runInNewContext('JSON.parse(text)', { text: JSON.stringify(value) });
  const link = (/** @type {string} */ href) => ({ id: 'link-card', title: 'Link card', members: [
    { key: 'go', block: { type: 'action', label: 'Go', href }, wide: [1, 1, 2, 9] }] });
  const builtIns = COMPOSITIONS.map(({ metadata: { id, title, priority, group }, members }) =>
    ({ id, title, priority, group, members }));
  const { URL: realURL, structuredClone: realClone } = globalThis;
  /** @type {boolean[]} */ let links, admitted;
  // @ts-ignore: the sandbox has no URL
  globalThis.URL = undefined;
  globalThis.structuredClone = foreign;
  try {
    links = ['https://example.com/', 'javascript:0', 'http://1.2.3.999', 'http://xn--a.com', '/notes']
      .map((href) => admitComposition(link(href)).ok);
    admitted = builtIns.map((input) => admitComposition(input).ok);
  } finally { Object.assign(globalThis, { URL: realURL, structuredClone: realClone }); }
  assert.deepEqual(links, [true, false, false, false, true]);
  assert.deepEqual(admitted, builtIns.map(() => true));
  assert.ok(builtIns.some(({ members }) => members.some(({ block }) => Array.isArray(block.items))), 'a list');
});

test('invalid compositions are refused with structured findings', () => {
  /** @type {[label: string, input: unknown, code: string][]} */
  const cases = [
    ['not an object', null, 'composition'],
    ['unknown field', variant((c) => { c.script = 'run()'; }), 'field'],
    ['bad id', variant((c) => { c.id = 'Media Split'; }), 'id'],
    ['numbered id', variant((c) => { c.id = 'media-2'; }), 'id'],
    ['blank title', variant((c) => { c.title = ' '; }), 'title'],
    ['unknown priority', variant((c) => { c.priority = 'urgent'; }), 'priority'],
    ['unknown group', variant((c) => { c.group = 'misc'; }), 'group'],
    ['no members', variant((c) => { c.members = []; }), 'members'],
    ['13 members', variant((c) => {
      c.members = Array.from({ length: 13 }, (_, i) => ({ key: `p${'abcdefghijklm'[i]}`,
        block: { type: 'paragraph', text: 'Words.' }, wide: [i + 1, 1, i + 2, 9] }));
    }), 'members'],
    ['member field', variant((c) => { c.members[0].onclick = 'run()'; }), 'field'],
    ['duplicate key', variant((c) => { c.members[1].key = 'title'; }), 'key-duplicate'],
    ['raw markup block', variant((c) => { c.members[1].block.type = 'html'; }), 'block-type'],
    ['fixed id', variant((c) => { c.members[1].block.id = 'body'; }), 'block-id'],
    ['bound block', variant((c) => { c.members[1].block.binding = { field: 'title' }; }), 'block-binding'],
    ['box not 4 lines', variant((c) => { c.members[0].wide = [1, 1, 2]; }), 'area'],
    ['box ends before it starts', variant((c) => { c.members[0].wide = [2, 1, 1, 11]; }), 'area'],
    ['box past the grid', variant((c) => { c.members[2].wide = [1, 12, 4, 27]; }), 'area-width'],
    ['box too tall', variant((c) => { c.members[2].wide = [1, 12, 40, 23]; }), 'area-rows'],
    ['box off the origin', variant((c) => { for (const m of c.members) m.wide[1] += 1; }), 'origin'],
    ['boxes overlap', variant((c) => { c.members[2].wide = [1, 10, 4, 23]; }), 'overlap'],
    ['tall box without its own row', variant((c) => { c.members[2].wide = [1, 12, 3, 23]; }), 'spare-row'],
    ['script link', variant((c) => { c.members[1].block = { type: 'action', label: 'Go', href: 'javascript:0' }; }),
      'block-field'],
    ['script image', variant((c) => { c.members[2].block.src = 'javascript:0'; }), 'block-field'],
    ['heading level 9', variant((c) => { c.members[0].block.level = 9; }), 'block-field'],
    ['look that is not a token', variant((c) => { c.members[2].block.tone = 'Loud!'; }), 'block-field'],
    ['field the type lacks', variant((c) => { c.members[1].block.style = 'wide'; }), 'block-field'],
  ];
  for (const [label, input, code] of cases) {
    const result = admitComposition(input);
    assert.equal(result.ok, false, label);
    if (result.ok !== false) continue;
    assert.equal(result.reason, 'invalid-composition', label);
    for (const finding of result.findings) {
      assert.deepEqual(Object.keys(finding).sort(), ['code', 'message', 'path'], label);
      assert.match(finding.path, /^composition/, label);
    }
    assert.ok(result.findings.some((f) => f.code === code), `${label}: ${JSON.stringify(result.findings)}`);
  }
});

test('code in a composition is refused as data and never runs', () => {
  let reads = 0;
  const getter = variant(() => {});
  Object.defineProperty(getter.members[0].block, 'heading', { enumerable: true, get() { reads++; return 'Hi'; } });
  const revoked = Proxy.revocable(variant(() => {}), {});
  revoked.revoke();
  const cyclic = variant((c) => { c.members[0].block.self = c.members[0].block; });
  const sparse = variant((c) => { c.members[0].wide = [1, 1, , 11]; });
  for (const [label, input] of [
    ['getter', getter], ['revoked proxy', revoked.proxy], ['cycle', cyclic], ['sparse list', sparse],
    ['function', variant((c) => { c.members[0].block.level = () => 2; })],
    ['class instance', variant((c) => { c.members[0].block.date = new Date(0); })],
    ['symbol key', variant((c) => { c.members[0].block[Symbol('hidden')] = 1; })],
    ['inherited fields', Object.assign(Object.create({ title: 'Inherited' }), variant(() => {}))],
  ]) {
    const result = admitComposition(input);
    assert.equal(result.ok, false, label);
    if (result.ok === false) assert.equal(result.findings[0].code, 'data', label);
  }
  assert.equal(reads, 0);
});
