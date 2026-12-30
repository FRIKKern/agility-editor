// The surface parity audit ends on a page that holds itself, and reads shared parts once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSurfaceParity } from './surface-parity.js';

/** A synthetic Web document and its projection. */
function fixture() {
  const blocks = () => [
    { id: 'title', type: 'heading', level: 1, heading: 'Harbour walk', binding: { field: 'walk.title' } },
    { id: 'body', type: 'paragraph', text: 'The path follows the quay.' },
    { id: 'map', type: 'figure', caption: 'Quay map', child: { src: '/quay.png', alt: 'The quay at noon' },
      binding: { field: 'walk.map', mode: 'media' } },
  ];
  return { web: { blocks: [{ type: 'section', blocks: blocks() }] }, target: { blocks: blocks() } };
}

/** @param {{ issues: { code: string }[] }} result */
const codes = (result) => result.issues.map(({ code }) => code);

/** A proxy over `value` that counts each trap by name. @param {object} value @param {Record<string, number>} count */
function counted(value, count) {
  return new Proxy(value, new Proxy({}, {
    get: (_, name) => (/** @type {unknown[]} */ ...args) => {
      count[String(name)] = (count[String(name)] ?? 0) + 1;
      return Reflect[name](...args);
    },
  }));
}

test('a cycle ends as a finding, and a shared chain is read once with the same answer on each path', () => {
  const { web, target } = fixture();
  /** @type {Record<string, unknown>} */ const loop = {};
  loop.text = loop;
  const looped = fixture();
  looped.target.blocks[0].heading = /** @type {never} */ (loop);
  assert.deepEqual(codes(auditSurfaceParity(looped.web, 'mail', looped.target)), ['heading-empty', 'text-erased']);
  const nested = fixture();
  const section = { type: 'section', blocks: /** @type {unknown[]} */ ([]) };
  section.blocks.push(section);
  nested.web.blocks.push(/** @type {never} */ (section));
  assert.deepEqual(codes(auditSurfaceParity(nested.web, 'mail', target)), ['block-nesting']);

  /** @type {Record<string, number>} */ const count = {};
  let chain = counted(['Harbour walk'], count);
  for (let i = 0; i < 24; i++) chain = counted([chain, chain], count);
  const shared = fixture();
  shared.web.blocks[0].blocks[0].heading = chain;
  shared.target.blocks[0].heading = chain;
  assert.deepEqual(auditSurfaceParity(shared.web, 'mail', shared.target), auditSurfaceParity(web, 'mail', target));
  assert.equal(count.get ?? 0, 0);
  assert.equal(count.ownKeys, 25);
});
