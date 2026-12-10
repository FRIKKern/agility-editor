import assert from 'node:assert/strict';
import test from 'node:test';
import { planMailEnvelope } from './mail-envelope.js';
import { OpRefused } from './place.js';

const settings = { from: `news@${['dispatch', 'invalid'].join('.')}` };
const empty = { blocks: [] };
const refused = (code, path) => (error) =>
  error instanceof OpRefused && error.code === code && error.findings[0]?.path === path;

test('the preheader element escapes its text', () => {
  const { html } = planMailEnvelope(empty, { ...settings, preheader: { text: '<b>Fish & "chips"</b>' } }).preheader;
  assert.ok(html.includes('&lt;b&gt;Fish &amp; &quot;chips&quot;&lt;/b&gt;&zwnj;'), html);
  assert.equal(html.match(/</g).length, 2);
});

test('literal copy keeps braces as words, and a plan without a sender leaves From to whoever sends', () => {
  const plan = planMailEnvelope(empty, { subject: { text: 'Use {{ braces }} freely' }, preheader: { text: '}}' } });
  assert.deepEqual(plan.headers, { Subject: 'Use {{ braces }} freely' });
  assert.equal(plan.preheader.text, '}}');
  assert.throws(() => planMailEnvelope(empty, { subject: '{{ braces }}' }), refused('mail-template', 'subject'));
  assert.throws(() => planMailEnvelope(empty, { subject: { text: 'Two\nlines' } }),
    refused('mail-header-value', 'subject'));
  assert.throws(() => planMailEnvelope(empty, { from: '' }), refused('mail-address', 'from'));
});
