// A block id may be any string, __proto__ included (src/model/migrate-section.js), so a snapshot keeps that block's
// places key as data, and only there: doc.sections[n].layout.frames.<frame>.places, naming one of the section's ids.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { migrateSection } from '../model/migrate-section.js';
import { decodeDocSnapshot, encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

/** @param {string} json */
const wire = (json) => `{"checksum":"sha256:${createHash('sha256').update(json).digest('hex')}","snapshot":${json}}`;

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
  const fake = `{"blocks":[{"id":"__proto__","type":"x"}],"layout":{"frames":{"sm":{"places":{${place}}}}}}`;
  const hostile = [
    json.replace('"id":"__proto__"', '"id":"p1"'), // no block of that section is called __proto__
    json.replace(place, '"__proto__":{"__proto__":{"polluted":true},"area":[4,2,7,12]}'), // inside the place
    json.replace('"frames":{', '"frames":{"__proto__":{"places":{}},'), // a frame name
    json.replace('"layout":{', '"layout":{"__proto__":{"polluted":true},'), // the layout itself
    json.replace('"layout":{', '"places":{"__proto__":{"polluted":true}},"layout":{'), // places off the path
    // a section with no blocks
    json.replace('"sections":[{', '"sections":[{"layout":{"frames":{"wide":{"places":{' + place + '}}}}},{'),
    // a section-shaped value anywhere but doc.sections[n]
    ...[fake, `{"doc":{"sections":[${fake}]}}`].flatMap((value) => [ // bare, or as a nested snapshot's doc
      json.replace('"type":"paragraph"', `"content":${value},"type":"paragraph"`),
      json.replace(',"version":2', `,"values":{"x":${value}},"version":2`),
      json.replace(',"version":2', `,"schema":${value},"version":2`),
      json.replace(place, `"__proto__":{"area":[4,2,7,12],"x":${value}}`),
      json.replace('"sections":[', `"sections":[{"x":${value}},`),
    ]),
    json.replace('{"doc":{', `{"doc":${fake.slice(0, -1)},`),
    // frames as a list: a frame is named by a key, never a list index
    json.replace('"sections":[', `"sections":[${fake.replace('{"sm":', '[').replace('}}}}}}', '}}}]}}')},`),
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

test('takes block ids from the data it read once, so a proxy cannot show a second read another id', () => {
  const real = JSON.parse(JSON.stringify(renamed('__proto__')).replace('"id":"__proto__"', '"id":"p1"'));
  const shown = renamed('__proto__').blocks;
  const byGet = new Proxy(real, { get: (target, key) => (key === 'blocks' ? shown : Reflect.get(target, key)) });
  const byDescriptor = renamed('__proto__');
  const id = { value: 'p1', enumerable: true, configurable: true, writable: true };
  byDescriptor.blocks[1] = new Proxy(shown[1], {
    getOwnPropertyDescriptor: (target, key) => (key === 'id' ? id : Reflect.getOwnPropertyDescriptor(target, key)),
  });
  for (const section of [byGet, byDescriptor]) {
    assert.throws(() => encodeDocSnapshot({ doc: { sections: [section] } }), /unsafe key/);
    assert.throws(() => migrateSnapshotVersion({ doc: { sections: [section] }, version: 2 }), /unsafe key/);
  }
});
