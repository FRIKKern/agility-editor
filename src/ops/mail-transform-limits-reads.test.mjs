// mail-transform stops at a fixed number of read steps, so data that doubles at every level can't hang the email.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as mailTransform from './mail-transform.js';
import { STEPS } from './mail-transform-read.js';

const { MailTransformError } = mailTransform;
/** @typedef {import('./mail-context.js').BindingContext} BindingContext */
/** @param {unknown} section @param {unknown} [context] */
const transformWebToMail = (section, context) => mailTransform.transformWebToMail(section,
  /** @type {BindingContext} */ (context));
/** @param {unknown} section @param {unknown} mail @param {unknown} [context] */
const verifyMailIntegrity = (section, mail, context) => mailTransform.verifyMailIntegrity(section, mail,
  /** @type {BindingContext} */ (context));

const context = () => ({ doc: { story: { title: 'Bound news' } },
  schema: { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story heading' }] } });
/** @param {Record<string, unknown>} [extra] */
const section = (extra = {}) => ({ type: 'section', id: 'main', layout: {}, ...extra, blocks: [
  { id: 'title', type: 'heading', level: 2, binding: { field: 'story.title' }, intent: { readingGroup: 'top' } },
  { id: 'body', type: 'paragraph', text: 'A note', intent: { readingGroup: 'top', priority: 2 } },
  { id: 'cover', type: 'figure', src: '/cover.png', alt: 'A kite', intent: { fallbackKind: 'card' } },
  { id: 'clip', type: 'video', src: '/clip.mp4' },
] });

/** The finding `run` is refused with, or null. @param {() => unknown} run */
function refusal(run) {
  try {
    run();
    return null;
  } catch (error) {
    assert.ok(error instanceof MailTransformError, String(error));
    return { ...error.finding };
  }
}
/** @param {string} path */
const overBudget = (path) => ({ code: 'mail-data', path, message: `needs more than ${STEPS} read steps` });

test('a doubling graph is refused at the argument it hides in, never walked, and the next call runs whole', () => {
  /** @type {object} */ let shared = {};
  for (let i = 0; i < 40; i++) shared = { left: shared, right: shared };
  const started = Date.now();
  assert.deepEqual(refusal(() => transformWebToMail(section({ shared }), context())), overBudget('section'));
  assert.deepEqual(refusal(() => transformWebToMail(section(), { ...context(), doc: { shared } })), overBudget('doc'));
  const mail = transformWebToMail(section(), context());
  assert.deepEqual(verifyMailIntegrity(section(), { ...mail, shared }, context()),
    { ok: false, findings: [overBudget('mail')] });
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual(verifyMailIntegrity(section(), structuredClone(mail), context()), { ok: true, findings: [] });
});
