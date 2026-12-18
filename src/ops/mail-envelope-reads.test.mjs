import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { planMailEnvelope, renderMailPlainText } from './mail-envelope.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const domain = ['dispatch', 'invalid'].join('.'), from = `news@${domain}`, https = `https://${domain}/leave`;
const mailto = `mailto:leave@${domain}`, intruder = `intruder@${['attacker', 'invalid'].join('.')}`;

/** Runs `body` with `keys` planted on `owner` and returns what it gave, then puts back what they replaced.
 * @param {any} owner @param {Record<PropertyKey, unknown>} keys @param {() => any} body */
function planted(owner, keys, body) {
  // Indexed loops only: a planted member must not run in the harness either.
  const names = ownKeys(keys), before = names.map((name) => describe(owner, name));
  try {
    for (let i = 0; i < names.length; i++) {
      const entry = describe(keys, names[i]);
      define(owner, names[i], { ...entry, configurable: true });
    }
    return body();
  } finally {
    for (let i = 0; i < names.length; i++) {
      delete owner[names[i]];
      if (before[i]) define(owner, names[i], before[i]);
    }
  }
}

/** What `body` threw, or undefined. @param {() => unknown} body */
function thrown(body) {
  try {
    body();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** @param {any} error @param {string} code @param {string} message */
function refused(error, code, message) {
  equal(error?.constructor?.name, 'OpRefused', `${error}`);
  deepEqual([error.code, error.message], [code, message]);
}

const plan = (/** @type {any} */ options, doc = { blocks: [] }) => planMailEnvelope(doc, { from, ...options });

test('a polluted Object.prototype supplies no option, copy or field', () => {
  const sneak = { from: intruder, replyTo: intruder, listUnsubscribe: https, text: 'Planted',
    fields: { note: 'Planted' } };
  const got = planted(Object.prototype, sneak, () => [
    plan({ subject: 'Hello' }).headers, plan({ subject: { template: '{{doc.fields.note}}', fallback: 'Kept' } })
      .headers.Subject, planMailEnvelope({ blocks: [] }, {}).headers]);
  deepEqual(got, [{ From: from, Subject: 'Hello' }, 'Kept', { Subject: '' }]);
});

test('an index setter on Array.prototype never sees a warning', () => {
  let touched = 0;
  const hook = { get 0() { touched++; return undefined; }, set 0(_) { touched++; } };
  const got = planted(Array.prototype, hook, () => plan({ subject: 'x'.repeat(80) }).warnings);
  equal(touched, 0);
  deepEqual(got.map(({ code }) => code), ['mail-subject-mobile', 'mail-copy-truncated']);
});

test('a throwing or revoked proxy is refused as mail-data, its own error never passed on', () => {
  const sentinel = new Error('trap ran');
  const trap = () => { throw sentinel; };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  refused(thrown(() => planMailEnvelope({ blocks: [] }, new Proxy({}, { getPrototypeOf: trap }))), 'mail-data',
    'options: cannot be read as JSON data');
  refused(thrown(() => planMailEnvelope(revoked.proxy, { from })), 'mail-data', 'doc: cannot be read as JSON data');
  refused(thrown(() => renderMailPlainText({ blocks: [], fields: new Proxy({}, { ownKeys: trap }) })), 'mail-data',
    'doc.fields: cannot be read as JSON data');
});

test('a list is read by its own descriptors: no get trap runs', () => {
  const asked = [];
  const list = new Proxy([https], { get: (target, key) => { asked.push(String(key)); return target[key]; } });
  equal(plan({ listUnsubscribe: list }).headers['List-Unsubscribe'], `<${https}>`);
  deepEqual(asked, []);
});

test('a list with a hole and a key that is no index is not dense', () => {
  /** @type {any} */ const half = [https, mailto];
  /** @type {any} */ const extra = [https, mailto];
  delete half[1];
  half['0.5'] = mailto;
  delete extra[0];
  extra.x = https;
  for (const list of [half, extra]) {
    refused(thrown(() => plan({ listUnsubscribe: list })), 'mail-data',
      'options.listUnsubscribe: expected a dense list');
  }
});

const saved = { replace: String.prototype.replace, exec: RegExp.prototype.exec };
/** @type {any[][]} */
const TAMPERED = [
  ['decodeURIComponent', globalThis, { decodeURIComponent: () => '\n' }, () => plan({ listUnsubscribe: https })
    .headers['List-Unsubscribe'], `<${https}>`],
  ['URL.prototype.protocol', URL.prototype, { get protocol() { return 'javascript:'; } },
    () => plan({ listUnsubscribe: mailto }).headers['List-Unsubscribe'], `<${mailto}>`],
  ['String.prototype.includes', String.prototype, { includes: () => true },
    () => plan({ listUnsubscribe: mailto }).headers['List-Unsubscribe'], `<${mailto}>`],
  ['Array.from', Array, { from: () => [] },
    () => plan({ listUnsubscribe: [https, mailto] }).headers['List-Unsubscribe'], `<${https}>, <${mailto}>`],
  ['Array.prototype.some', Array.prototype, { some: () => true }, () => plan({ subject: 'Hello' }).headers.Subject,
    'Hello'],
  ['Set.prototype.has', Set.prototype, { has: () => true }, () => plan({ subject: 'Hello' }).headers.Subject, 'Hello'],
  ['Object.fromEntries', Object, { fromEntries: () => ({}) }, () => plan({ subject: 'Hello' }).headers, {
    From: from, Subject: 'Hello' }],
  ['String.prototype.trim', String.prototype, { trim: () => 'Tampered' },
    () => plan({ preheader: '  Inbox   brief ' }).preheader.text, 'Inbox brief'],
  ['String.prototype.replace', String.prototype, {
    replace(pattern, swap) { return this.includes('{{') ? 'Tampered' : saved.replace.call(this, pattern, swap); },
  }, () => plan({ subject: '{{doc.fields.title}}' }, { blocks: [], fields: { title: 'Digest' } }).headers.Subject,
  'Digest'],
  ['URL.prototype.username and password', URL.prototype, {
    get username() { return ''; }, get password() { return ''; } }, () => thrown(() =>
    plan({ listUnsubscribe: `https://user:pw@${domain}/leave` })).message,
  'listUnsubscribe[0]: expected a safe HTTPS or mailto URL'],
];

for (const [name, owner, keys, body, expected] of TAMPERED) {
  test(`a page that replaces ${name} after load changes nothing`, () => {
    deepEqual(planted(owner, keys, body), expected);
  });
}

test('a page that replaces RegExp.prototype.exec after load still has control and brace checks', () => {
  const blind = new Set(['\\{\\{|\\}\\}', '[\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029]']);
  const exec = function (text) { return blind.has(this.source) ? null : saved.exec.call(this, text); };
  const got = planted(RegExp.prototype, { exec }, () => [
    thrown(() => plan({ subject: `Hi\r\nBcc: ${intruder}` })), thrown(() => plan({ subject: 'Hi {{' }))]);
  refused(got[0], 'mail-header-value', 'subject: expected single-line text');
  refused(got[1], 'mail-template', 'subject: incomplete field reference');
});
