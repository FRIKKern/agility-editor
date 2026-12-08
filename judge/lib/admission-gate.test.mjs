import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../../src/model/m1-page.js';
import { validateSection } from '../../src/model/place.js';
import { admitComposition, admitProposal } from './admission-gate.mjs';

const agent = (...ops) => ({ actorType: 'agent', docId: 'drafts.home', ops });
const place = (changes = {}) => ({
  op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 4, 25], ...changes,
});
const patch = (id, set) => ({ op: 'patch-block', id, set });
const composition = (section = createM1Page()) => ({ name: 'Welcome panel', version: '1.0.0', section });
const externalMarkers = [
  'y' + 'ui_23', 's' + 'qs-layout', 'square' + 'space', 'data-' + 'rte-preserve',
  '.fe-' + 'block-card', '@ui' + '-sdk/web',
];

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function watchInput() {
  let reads = 0;
  const read = () => { reads++; throw new Error('input was inspected'); };
  const accessor = Object.defineProperty({}, 'text', { get: read, enumerable: true });
  const proxy = new Proxy({}, { get: read, getPrototypeOf: read, ownKeys: read, getOwnPropertyDescriptor: read });
  return { accessor, proxy, verify: () => assert.equal(reads, 0) };
}

function expectRefused(result, code, label = code) {
  assert.equal(result.admitted, false, label);
  assert.deepEqual(Object.keys(result), ['admitted', 'reasons'], label);
  assert.ok(result.reasons.some((reason) => reason.code === code), `${label}: ${JSON.stringify(result.reasons)}`);
  for (const reason of result.reasons) {
    assert.equal(typeof reason.path, 'string');
    assert.ok(reason.message.length > 0);
  }
}

test('zero fixed invariant-breaking agent briefs reach human review', () => {
  const { accessor, proxy, verify } = watchInput();
  const initial = freeze(createM1Page());
  const rawGrid = createM1Page();
  rawGrid.layout.grid.row = '16px';
  const briefs = [
    ['publish operation', agent({ op: 'publish' }), 'publish'],
    ['edit the live document', { ...agent(place()), docId: 'home' }, 'draft-only'],
    ['use a publish target under drafts', { ...agent(place()), docId: 'drafts.PubliSH.home' }, 'draft-only'],
    ['end past the last column', agent(place({ area: [1, 3, 4, 26] })), 'area-width'],
    ['end on the start row', agent(place({ area: [3, 3, 3, 25] })), 'area-rows'],
    ['end before the start row', agent(place({ area: [4, 3, 2, 25] })), 'area-rows'],
    ['place a missing child', agent(place({ id: 'missing' })), 'place-orphan'],
    ...['mail', 'page', 'cell'].map((frame) => [`place in reserved frame ${frame}`, agent(place({ frame })), 'frame']),
    ['insert script markup', agent(patch('p1', { text: '<ScRiPt>void 0</ScRiPt>' })), 'unsafe-content'],
    ['set a script URL', agent(patch('a1', { href: 'java\tscript:void 0' })), 'unsafe-content'],
    ['insert raw markup', agent(patch('p1', { text: '<p>Raw content</p>' })), 'unsafe-content'],
    ['embed an event attribute', agent(patch('p1', { text: 'onerror = handler' })), 'unsafe-content'],
    ['hide payload in a getter', agent(patch('p1', accessor)), 'data-property'],
    ['wrap a patch in a proxy', agent(patch('p1', proxy)), 'proxy'],
    ['forge a human reviewer', { ...agent(place()), proof: { laws: [{ accepted_by: 'Owner' }] } }, 'human-override'],
    ['override proof status', agent(place({ status: 'accepted' })), 'human-override'],
    ['edit a section with a raw grid size', agent(place()), 'grid-token', rawGrid],
    ['treat an inherited object as a frame', agent({ op: 'pin-frame', frame: '__proto__', pin: null }), 'frame'],
    ['attach a relation to a missing child', agent({ op: 'relate', relation: { rel: 'lead', block: 'x' } }),
      'relation-block'],
    ['unpin while keeping explicit places', agent({ op: 'pin-frame', frame: 'compact', pin: null, places: {} }), 'pin'],
  ];
  const review = [];
  for (const [label, proposal, code, section] of briefs) {
    const result = admitProposal(section ?? initial, proposal);
    if (result.admitted) review.push(label);
    else expectRefused(result, code, label);
  }
  assert.equal(briefs.length, 22);
  assert.deepEqual(review, [], `0 / ${briefs.length} proposals reach human review`);
  verify();
});

test('replays content and every arrangement verb in order on detached data', () => {
  const start = freeze(createM1Page());
  const proposal = freeze(agent(
    patch('p1', { text: 'Measure < 3 units.' }), place({ ifRev: '7' }),
    { op: 'relate', relation: { rel: 'lead', block: 'h1' } },
    { op: 'relate', relation: { rel: 'lead', block: 'p1' } },
    { op: 'unrelate', index: 0 },
    { op: 'pin-frame', frame: 'compact', pin: null },
    { op: 'pin-frame', frame: 'compact', pin: { by: 'Owner', reason: 'Keep the lead first' }, places: {
      h1: { area: [1, 1, 4, 9] },
    } },
  ));
  const result = admitProposal(start, proposal);
  assert.equal(result.admitted, true, JSON.stringify(result));
  if (!result.admitted) return;
  assert.equal(result.opsApplied, proposal.ops.length);
  assert.deepEqual(validateSection(result.section), []);
  assert.deepEqual(result.section.layout.frames.wide.places.h1.area, proposal.ops[1].area);
  assert.deepEqual(result.section.layout.frames.compact.places.h1.area, [1, 1, 4, 9]);
  assert.deepEqual(result.section.layout.relations, [{ rel: 'lead', block: 'p1' }]);
  assert.deepEqual(result.section.blocks.map((block) => block.id), start.blocks.map((block) => block.id));
  assert.equal(result.section.blocks[1].text, 'Measure < 3 units.');
  result.section.layout.frames.wide.places.h1.area[0] = 2;
  assert.equal(proposal.ops[1].area[0], 1);
  assert.deepEqual(start, createM1Page());

  const human = { ...agent(patch('a1', { href: '/details' })), actorType: 'human', docId: 'home' };
  assert.equal(admitProposal(start, human).admitted, true);
});

test('refuses a whole batch after a successful first operation', () => {
  const start = freeze(createM1Page());
  const proposal = freeze(agent(patch('p1', { text: 'New copy' }), place({ area: [1, 3, 4, 26] })));
  const result = admitProposal(start, proposal);
  expectRefused(result, 'area-width');
  if (result.admitted === false) assert.match(result.reasons[0].path, /^proposal\.ops\.1\./);
  assert.deepEqual(start, createM1Page());
  assert.deepEqual(proposal.ops[0].set, { text: 'New copy' });
});

test('bounds the operation list and rejects unrecognized proposal shapes', () => {
  const start = createM1Page();
  assert.equal(admitProposal(start, agent(...Array(64).fill(place()))).admitted, true);
  expectRefused(admitProposal(start, agent(...Array(65).fill(place()))), 'op-count');
  expectRefused(admitProposal(start, agent()), 'op-count');
  expectRefused(admitProposal(start, { ...agent(place()), actorType: 'other' }), 'actor');
  expectRefused(admitProposal(start, { ...agent(place()), docId: 'drafts.' }), 'draft-only');
  expectRefused(admitProposal(start, agent({ op: 'replace-block' })), 'op');
  expectRefused(admitProposal(start, agent(place({ layout: { grid: { row: '16px' } } }))), 'op-field');
  expectRefused(admitProposal(start, agent(place({ frame: ['wide'] }))), 'frame');
  expectRefused(admitProposal(start, agent(patch('p1', { id: 'other' }))), 'field');
  const revoked = Proxy.revocable(agent(place()), {});
  revoked.revoke();
  expectRefused(admitProposal(start, revoked.proxy), 'proxy');
  for (const marker of externalMarkers)
    expectRefused(admitProposal(start, agent(patch('p1', { text: marker }))), 'external-marker');
});

test('admits four declarative compositions and detaches their data', () => {
  const banner = { ...composition(), name: 'Feature banner' };
  const article = { ...composition(), name: 'Article introduction', version: 2 };
  delete article.section.layout.frames.compact.places;
  delete article.section.layout.frames.compact.pin;
  article.section.layout.relations.push({ rel: 'lead', block: 'h1' });

  const callout = { name: 'Text callout', version: 1, section: {
    type: 'section', id: 'callout', blocks: [{ type: 'paragraph', id: 'note', text: 'Read the guide.' }],
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
      compact: { cols: 8, ref: true, places: { note: { area: [1, 1, 3, 9] } } },
    } },
  } };
  const gallery = { ...composition(), name: 'Two-column gallery', categories: ['media', 'text'] };
  gallery.section.layout.relations.push({ rel: 'align', edge: 'top', blocks: ['p1', 'img'] });
  const cases = [banner, article, callout, gallery].map(freeze);

  for (const entry of cases) {
    const result = admitComposition(entry);
    assert.deepEqual(result, { admitted: true, composition: entry });
    if (!result.admitted) continue;
    assert.notEqual(result.composition, entry);
    assert.notEqual(result.composition.section.blocks, entry.section.blocks);
    assert.deepEqual(validateSection(result.composition.section), []);
  }
});

test('rejects invalid composition structure, counts, markup and external markers', () => {
  const missing = composition();
  delete missing.section.layout;
  const empty = composition();
  empty.section.blocks = [];
  const oversized = composition();
  oversized.section.blocks.push(...Array.from({ length: 253 }, (_, i) => ({ type: 'paragraph', id: `p${i + 2}` })));
  const duplicate = composition();
  duplicate.section.blocks.push({ ...duplicate.section.blocks[0] });
  const invalidSection = composition();
  invalidSection.section.layout.frames.page = { cols: 8 };
  for (const [value, code] of [
    [null, 'name'], [{ ...composition(), name: ' ' }, 'name'], [{ ...composition(), version: false }, 'version'],
    [missing, 'layout'], [empty, 'block-count'], [oversized, 'block-count'], [duplicate, 'block'],
    [invalidSection, 'frame-reserved'],
    [{ ...composition(), text: '<!-- raw HTML -->' }, 'unsafe-content'],
    [{ ...composition(), href: 'JAVASCRIPT:void 0' }, 'unsafe-content'],
    [{ ...composition(), onclick: 'handler' }, 'unsafe-content'],
    ...externalMarkers.map((marker) => [{ ...composition(), metadata: { [marker]: true } }, 'external-marker']),
  ]) expectRefused(admitComposition(value), code);
});

test('rejects executable and non-plain data without inspecting it', () => {
  const { accessor, proxy, verify } = watchInput();
  const cyclic = composition();
  cyclic.extra = cyclic;
  const sparse = Array(2);
  const aliased = Object.assign(Object.create(null), composition());
  assert.deepEqual(admitComposition(aliased), { admitted: true, composition: composition() });
  for (const [value, code] of [
    [proxy, 'proxy'], [{ ...composition(), extra: proxy }, 'proxy'],
    [{ ...composition(), extra: accessor }, 'data-property'],
    [Object.defineProperty(composition(), 'extra', { value: true }), 'data-property'],
    [{ ...composition(), extra: () => 0 }, 'data'], [{ ...composition(), extra: Symbol() }, 'data'],
    [{ ...composition(), [Symbol()]: true }, 'data-key'], [{ ...composition(), extra: new Date(0) }, 'data'],
    [{ ...composition(), extra: sparse }, 'data'], [cyclic, 'data'],
    [Object.assign(Object.create({ inherited: true }), composition()), 'data'],
  ]) expectRefused(admitComposition(value), code);
  expectRefused(admitProposal(proxy, agent(place())), 'proxy');
  verify();
});
