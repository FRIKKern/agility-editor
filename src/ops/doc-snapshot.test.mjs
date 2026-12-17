import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { migrateSection } from '../model/migrate-section.js';
import { decodeDocSnapshot, encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

function checksum(json) {
  return 'sha256:' + createHash('sha256').update(json, 'utf8').digest('hex');
}

function wire(json) {
  return '{"checksum":"' + checksum(json) + '","snapshot":' + json + '}';
}

test('round-trips a Universal Block draft with frames, bindings, values and Tier-1 profiles', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title' };
  section.blocks[0].intent = { readingGroup: 'intro', boundFieldRefs: ['title'] };
  const snapshot = {
    doc: { sections: [section], id: 'draft' },
    schema: { type: 'page', fields: [{ name: 'title', title: 'Title', type: 'text' }] },
    values: { title: 'Welcome to the draft' },
    surfaces: { web: { frame: 'wide' }, email: { preheader: 'Read on' }, tui: { columns: 80 } },
  };
  const encoded = encodeDocSnapshot(snapshot);
  assert.deepEqual(decodeDocSnapshot(encoded), { ...snapshot, version: 2 });
  assert.equal(encodeDocSnapshot(decodeDocSnapshot(encoded)), encoded);
  assert.notStrictEqual(decodeDocSnapshot(encoded).doc, snapshot.doc);
});

test('sorts keys recursively as strings and preserves array order', () => {
  const input = { doc: { c: { z: 1, a: 2 }, b: [2, 1], 2: 'two', 10: 'ten' } };
  const reordered = { doc: { 10: 'ten', 2: 'two', b: [2, 1], c: { a: 2, z: 1 } }, version: 2 };
  const json = '{"doc":{"10":"ten","2":"two","b":[2,1],"c":{"a":2,"z":1}},"version":2}';
  assert.equal(encodeDocSnapshot(input), wire(json));
  assert.equal(encodeDocSnapshot(reordered), wire(json));
  assert.deepEqual(decodeDocSnapshot(wire(json)), reordered);
  assert.notEqual(encodeDocSnapshot({ doc: { ...input.doc, b: [1, 2] } }), wire(json));
});

test('uses standard SHA-256 over UTF-8 across padding boundaries', () => {
  for (const size of [0, 24, 25, 32, 33, 34, 55, 56, 63, 64, 65, 1024]) {
    const doc = { text: 'x'.repeat(size) };
    assert.equal(encodeDocSnapshot({ doc }), wire(JSON.stringify({ doc, version: 2 })));
  }
  const doc = { text: 'Æ界🙂\n"\\\ud800' };
  const encoded = encodeDocSnapshot({ doc });
  assert.equal(encoded, wire(JSON.stringify({ doc, version: 2 })));
  assert.deepEqual(decodeDocSnapshot(encoded).doc, doc);
});

test('upgrades a checked v1 payload and retains the entire legacy email profile', () => {
  const legacy = Object.freeze({
    version: 1,
    doc: Object.freeze({ blocks: Object.freeze([]) }),
    surfaces: Object.freeze({
      mail: Object.freeze({ extra: [1, 2], preheader: 'First look' }),
      tui: Object.freeze({ columns: 80 }),
      web: Object.freeze({ frame: 'wide' }),
    }),
  });
  const current = {
    version: 2, doc: legacy.doc,
    surfaces: { email: legacy.surfaces.mail, tui: legacy.surfaces.tui, web: legacy.surfaces.web },
  };
  const json = JSON.stringify({ doc: legacy.doc, surfaces: legacy.surfaces, version: 1 });
  assert.deepEqual(decodeDocSnapshot(wire(json)), current);
  assert.deepEqual(decodeDocSnapshot(wire(json.replace('"version":1', '"version":2'))), current);
  assert.equal(encodeDocSnapshot(legacy), encodeDocSnapshot(current));
  assert.equal(encodeDocSnapshot({ ...legacy, version: 2 }), encodeDocSnapshot(current));
  const migrated = migrateSnapshotVersion(legacy, 2);
  assert.deepEqual(migrated, current);
  assert.deepEqual(migrateSnapshotVersion(migrated), migrated);
  assert.deepEqual(migrateSnapshotVersion(legacy, 1), legacy);
  assert.notStrictEqual(migrated.doc, legacy.doc);
  assert.notStrictEqual(migrated.surfaces.email.extra, legacy.surfaces.mail.extra);
  assert.equal(legacy.version, 1);
  assert.equal(Object.hasOwn(legacy.surfaces, 'email'), false);
});

test('refuses unknown and backward versions, malformed metadata and ambiguous aliases', () => {
  const snapshot = { doc: { blocks: [] }, version: 2 };
  assert.throws(() => migrateSnapshotVersion(snapshot, 1), /downgrade/);
  assert.throws(() => migrateSnapshotVersion(snapshot, 3), /version/);
  assert.throws(() => migrateSnapshotVersion({ doc: {} }), /version/);
  for (const version of [0, 3, '1', null]) {
    assert.throws(() => encodeDocSnapshot({ ...snapshot, version }), /version/);
    assert.throws(() => decodeDocSnapshot(wire(JSON.stringify({ doc: {}, version }))), /version/);
  }
  assert.throws(() => encodeDocSnapshot({ doc: [] }), /doc object/);
  assert.throws(() => encodeDocSnapshot({ ...snapshot, schema: [] }), /schema/);
  assert.throws(() => encodeDocSnapshot({ ...snapshot, surfaces: null }), /profile map/);
  assert.throws(() => encodeDocSnapshot({ ...snapshot, surfaces: { web: [] } }), /profile object/);
  assert.throws(() => encodeDocSnapshot({ ...snapshot, surfaces: { pdf: {} } }), /Tier-1 surface/);
  assert.throws(() => encodeDocSnapshot({ ...snapshot, surfaces: { email: {}, mail: {} } }), /duplicate email/);
});

test('verifies the checksum before migration and rejects noncanonical or ambiguous wire text', () => {
  const json = '{"doc":{"label":"Draft"},"surfaces":{"mail":{"preheader":"Read on"}},"version":1}';
  const encoded = wire(json);
  for (const [from, to] of [['Draft', 'Changed'], ['"mail"', '"email"'], ['Read on', 'Next'], [':1}', ':2}']]) {
    assert.throws(() => decodeDocSnapshot(encoded.replace(from, to)), /checksum mismatch/);
  }
  assert.throws(() => decodeDocSnapshot(encoded.replace(checksum(json), 'sha256:' + '0'.repeat(64))), /checksum/);
  assert.throws(() => decodeDocSnapshot(' ' + encoded), /canonical JSON/);
  const duplicate = encoded.replace('"label":', '"\\u006cabel":0,"label":');
  assert.throws(() => decodeDocSnapshot(duplicate), /canonical JSON/);
  assert.throws(() => decodeDocSnapshot(encoded.replace('{"checksum":', '{"extra":true,"checksum":')), /canonical/);
  assert.throws(() => decodeDocSnapshot(encoded.slice(0, -1)), /malformed JSON/);
  assert.throws(() => decodeDocSnapshot({ snapshot: json }), /JSON text/);
  assert.throws(() => decodeDocSnapshot('{"snapshot":{}}'), /checksum/);
});

test('rejects unsafe keys at any depth even with an otherwise valid checksum', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const json = '{"doc":{"nested":[{"' + key + '":{"polluted":true}}]},"version":2}';
    const snapshot = JSON.parse(json);
    assert.throws(() => encodeDocSnapshot(snapshot), /unsafe key/);
    assert.throws(() => migrateSnapshotVersion(snapshot), /unsafe key/);
    assert.throws(() => decodeDocSnapshot(wire(json)), /unsafe key/);
    assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
  }
});

/** M1 with block p1 renamed to `id`, its places keyed as own properties. @param {string} id */
const renamed = (id) => JSON.parse(JSON.stringify(createM1Page()).replace('"id":"p1"', `"id":${JSON.stringify(id)}`)
  .replaceAll('"p1":{', `${JSON.stringify(id)}:{`));

test('keeps a placed block called __proto__, constructor or prototype as an own places key', () => {
  for (const id of ['__proto__', 'constructor', 'prototype']) {
    const section = renamed(id);
    const snapshot = { doc: { id: 'draft', sections: [section] }, version: 2 };
    const encoded = encodeDocSnapshot(snapshot);
    assert.equal(encoded, wire(JSON.stringify(JSON.parse(encoded).snapshot)));
    for (const restored of [decodeDocSnapshot(encoded), migrateSnapshotVersion(snapshot)]) {
      assert.deepEqual(restored, snapshot);
      const [back] = restored.doc.sections;
      for (const frame of ['wide', 'compact']) {
        const places = back.layout.frames[frame].places;
        assert.equal(Object.getPrototypeOf(places), Object.prototype);
        assert.deepEqual(Object.getOwnPropertyDescriptor(places, id)?.value, section.layout.frames[frame].places[id]);
      }
      assert.deepEqual(migrateSection(back).section, section);
    }
    assert.equal(encodeDocSnapshot(decodeDocSnapshot(encoded)), encoded);
    for (const key of ['area', 'focal', 'polluted']) assert.equal(Object.hasOwn(Object.prototype, key), false);
  }
});

test('still refuses a prototype name that is not a block id in a section\'s places', () => {
  const json = JSON.stringify({ doc: { sections: [renamed('__proto__')] }, version: 2 });
  const place = '"__proto__":{"area":[4,2,7,12]}';
  const hostile = [
    json.replace('"id":"__proto__"', '"id":"p1"'), // no block of that section is called __proto__
    json.replace(place, '"__proto__":{"__proto__":{"polluted":true},"area":[4,2,7,12]}'), // inside the place
    json.replace('"frames":{', '"frames":{"__proto__":{"places":{}},'), // a frame name
    json.replace('"layout":{', '"layout":{"__proto__":{"polluted":true},'), // the layout itself
    json.replace('"layout":{', '"places":{"__proto__":{"polluted":true}},"layout":{'), // places off the path
    // a section with no blocks
    json.replace('"sections":[{', '"sections":[{"layout":{"frames":{"wide":{"places":{' + place + '}}}}},{'),
  ];
  for (const text of hostile) {
    assert.notEqual(text, json);
    const bad = JSON.parse(text);
    assert.throws(() => encodeDocSnapshot(bad), /unsafe key/);
    assert.throws(() => migrateSnapshotVersion(bad), /unsafe key/);
    assert.throws(() => decodeDocSnapshot(wire(text)), /unsafe key/);
  }
  assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false);
});

test('rejects property accessors and toJSON hooks without invoking them', () => {
  let invoked = 0;
  const get = () => { invoked++; return 'value'; };
  const list = ['value'];
  Object.defineProperty(list, '0', { get });
  const roots = [
    Object.defineProperty({ doc: {} }, 'version', { get, enumerable: true }),
    Object.defineProperty({}, 'doc', { get, enumerable: true }),
    { doc: Object.defineProperty({}, 'hidden', { get }) },
    { doc: { list } },
    { doc: { toJSON: get } },
    { doc: {}, surfaces: Object.defineProperty({}, 'mail', { get, enumerable: true }) },
  ];
  for (const snapshot of roots) {
    assert.throws(() => encodeDocSnapshot(snapshot), /JSON data|data properties/);
    assert.throws(() => migrateSnapshotVersion(snapshot), /JSON data|data properties/);
  }
  assert.equal(invoked, 0);
});

test('rejects cycles and values JSON would silently discard, while allowing shared subtrees', () => {
  const cyclic = { links: [] };
  cyclic.links.push(cyclic);
  assert.throws(() => encodeDocSnapshot({ doc: cyclic }), /cycle/);
  assert.throws(() => migrateSnapshotVersion({ doc: cyclic, version: 1 }), /cycle/);
  for (const bad of [Infinity, NaN, undefined, 1n, new Date(0), Object.create({ inherited: true })]) {
    assert.throws(() => encodeDocSnapshot({ doc: { bad } }), /JSON data/);
  }
  assert.throws(() => encodeDocSnapshot({ doc: { sparse: Array(2) } }), /dense/);
  assert.throws(() => encodeDocSnapshot({ doc: { [Symbol('hidden')]: 1 } }), /string keys/);
  const shared = Object.assign(Object.create(null), { children: [] });
  const decoded = decodeDocSnapshot(encodeDocSnapshot({ doc: { first: shared, second: shared } }));
  assert.deepEqual(decoded.doc, { first: { children: [] }, second: { children: [] } });
  assert.notStrictEqual(decoded.doc.first, decoded.doc.second);
});
