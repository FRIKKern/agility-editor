import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFieldMigration } from './field-migrate.js';
import { DEPTH } from './field-migrate-read.js';
import { OpRefused } from './place.js';

const rename = { op: 'renameField', from: 'title', to: 'heading' };
const refused = (code) => (error) => error instanceof OpRefused && error.code === code;
const nest = (depth) => {
  /** @type {unknown} */ let value = 'leaf';
  for (let i = 0; i < depth; i++) value = { next: value };
  return value;
};

test('a value nested to DEPTH is copied and one level more is refused', () => {
  assert.equal(applyFieldMigration({ fields: { title: 'x' }, deep: nest(DEPTH - 1) }, {}, rename).doc.fields.heading,
    'x');
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' }, deep: nest(DEPTH + 1) }, {}, rename),
    refused('migration-data'));
});

test('cycles are refused', () => {
  const loop = { fields: { title: 'x' } };
  loop.self = loop;
  assert.throws(() => applyFieldMigration(loop, {}, rename), refused('migration-data'));
});
