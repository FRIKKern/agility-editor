// transformWebToMail and verifyMailIntegrity read their context once, as data: null is no context, and a getter, a
// proxy that throws or is revoked, or a section or document a proxy makes unreadable is a MailTransformError, never
// a TypeError or what a trap threw. A key only Object.prototype holds is never read as the section's, a block's or
// an intent's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWebToMail, verifyMailIntegrity } from './mail-transform.js';

/** @returns {any} */
const section = () => ({ type: 'section', id: 'main', layout: {}, blocks: [
  { id: 'title', type: 'heading', level: 2, heading: 'News', binding: { field: 'story.title' } },
  { id: 'one', type: 'paragraph', text: 'One' },
  { id: 'two', type: 'paragraph', text: 'Two' },
  { id: 'leaf', type: 'figure', alt: 'A leaf' },
] });
/** @returns {any} */
const context = () => ({ doc: { story: { title: 'Bound news' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story heading' }] } });

test('null context is no context, for the transform and its integrity check', () => {
  const unbound = section().blocks.slice(1);
  const web = { ...section(), blocks: unbound };
  const mail = transformWebToMail(web);
  assert.deepEqual(transformWebToMail(web, null), mail);
  assert.deepEqual(verifyMailIntegrity(web, structuredClone(mail), null), { ok: true, findings: [] });
});

test('the context is read once, and its data is still honoured', () => {
  let reads = 0;
  const counted = new Proxy(context(), {
    get: (target, key) => { reads++; return Reflect.get(target, key); },
    getOwnPropertyDescriptor: (target, key) => { reads++; return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  const mail = transformWebToMail(section(), context());
  const changed = structuredClone(mail);
  changed.chunks[0].nodes[0].content.heading = 'Changed';
  const { findings } = verifyMailIntegrity(section(), changed, counted);
  assert.deepEqual(findings.map(({ code, message }) => [code, message]),
    [['mail-block-changed', 'changed “Bound news”']]);
  assert.equal(reads, 2, 'doc and schema, once each, though a finding names the block from them');
  const [title] = mail.chunks[0].nodes;
  assert.deepEqual(title.boundFields.map(({ field, value }) => [field.name, value]), [['story.title', 'Bound news']]);
});
