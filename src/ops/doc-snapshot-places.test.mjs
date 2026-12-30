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
