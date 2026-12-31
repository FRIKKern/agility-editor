// Every mail table transformWebToMail returns reads back within DEPTH: the table wraps section data a few levels
// deeper (chunks, nodes, content, bound field entries, fallbacks), so the transform refuses a table a reader would
// find nested past the cap, and verifyMailIntegrity accepts every table it returns, as given and cloned.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as mailTransform from './mail-transform.js';
import { DEPTH } from './mail-transform-read.js';

const { MailTransformError } = mailTransform;
/** @typedef {import('./mail-context.js').BindingContext} BindingContext */
/** @param {unknown} section @param {unknown} [context] */
const transformWebToMail = (section, context) => mailTransform.transformWebToMail(section,
  /** @type {BindingContext} */ (context));
/** @param {unknown} section @param {unknown} mail @param {unknown} [context] */
const verifyMailIntegrity = (section, mail, context) => mailTransform.verifyMailIntegrity(section, mail,
  /** @type {BindingContext} */ (context));

/** @param {number} depth @param {(value: unknown) => unknown} make */
const nest = (depth, make) => {
  /** @type {unknown} */ let value = 'leaf';
  for (let i = 0; i < depth; i++) value = make(value);
  return value;
};
/** @param {unknown} a */
const record = (a) => ({ a });
/** @param {unknown[]} blocks @param {Record<string, unknown>} [extra] */
const web = (blocks, extra = {}) => ({ type: 'section', id: 'main', layout: {}, ...extra, blocks });
/** @param {Record<string, unknown>} [entry] */
const bound = (entry = {}) => ({ doc: { story: { title: 'Bound' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Title', ...entry }] } });
const heading = { id: 'title', type: 'heading', level: 2, binding: { field: 'story.title' } };

/** Each shape at nesting `n`: the section and context a transform is given. */
/** @type {Record<string, (n: number) => [unknown, unknown]>} */
const shapes = {
  'block content': (n) => [web([{ id: 'p', type: 'paragraph', text: 'A note', meta: nest(n, record) }]), bound()],
  'section data': (n) => [web([{ id: 'p', type: 'paragraph', text: 'A note' }], { deep: nest(n, record) }), bound()],
  'bound field schema entry': (n) => [web([heading]), bound({ extra: nest(n, record) })],
  'figure src': (n) => [web([{ id: 'f', type: 'figure', alt: 'A kite', src: nest(n, record) }]), bound()],
  'nested child with intent': (n) => [web([{ id: 'p', type: 'paragraph', text: 'A note',
    child: nest(n, (child) => ({ type: 'card', intent: { priority: 1 }, child })) }]), bound()],
};
const CAPS = [`nests deeper than ${DEPTH} levels`, `the mail table nests deeper than ${DEPTH} levels`];

test('every table a transform returns near the depth cap verifies, and every deeper one is refused cleanly', () => {
  for (const [name, make] of Object.entries(shapes)) {
    let accepted = 0, refused = 0;
    for (let n = DEPTH - 16; n <= DEPTH + 2; n++) {
      const [section, context] = make(n);
      let mail;
      try {
        mail = transformWebToMail(section, context);
      } catch (error) {
        assert.ok(error instanceof MailTransformError, `${name} ${n}: ${String(error)}`);
        assert.equal(error.finding.code, 'mail-data', `${name} ${n}`);
        assert.ok(CAPS.includes(error.finding.message), `${name} ${n}: ${error.finding.message}`);
        refused++;
        continue;
      }
      accepted++;
      for (const candidate of [mail, structuredClone(mail)]) {
        assert.deepEqual(verifyMailIntegrity(section, candidate, context), { ok: true, findings: [] }, `${name} ${n}`);
      }
    }
    assert.ok(accepted > 0 && refused > 0, `${name}: ${accepted} accepted, ${refused} refused`);
  }
});

test('a table the reader would find too deep is refused at section, though its section reads within the cap', () => {
  const [section, context] = shapes['section data'](DEPTH - 1);
  assert.throws(() => transformWebToMail(section, context), (error) => error instanceof MailTransformError &&
    error.finding.path === 'section' && error.finding.message === CAPS[1]);
  assert.throws(() => verifyMailIntegrity(section, {}, context), (error) => error instanceof MailTransformError &&
    error.finding.path === 'section' && error.finding.message === CAPS[1]);
});
