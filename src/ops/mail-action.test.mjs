import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planMailEnvelope, renderMailPlainText } from './mail-envelope.js';
import { renderMailHtml } from './mail-render.js';

const action = { id: 'read-guide', type: 'action' };

test('plain-text action placeholders use the same field titles as HTML', () => {
  const content = { binding: { field: 'cta' }, href: '/guide', label: 'Read the guide' };
  const doc = { blocks: [{ ...action, ...content }] };
  const field = { name: 'cta', title: 'Guide URL' };
  const fieldTitles = [field];
  const expected = '[Guide URL: no value yet]';
  assert.equal(renderMailPlainText(doc), '[cta: no value yet]');
  assert.equal(renderMailPlainText(doc, fieldTitles), expected);
  const plan = planMailEnvelope(doc, { from: 'editor@example.test', fieldTitles });
  assert.equal(plan.multipart.plainText.body, expected);
  const html = renderMailHtml([{ ...action, content, boundFields: [{ field, placeholder: true }] }]);
  assert.ok(html.includes(`<p dir="auto">${expected}</p>`));
});

test('legacy text-mode actions keep their bound words on the relative path fallback', () => {
  const content = { href: '/guide', binding: { field: 'cta', mode: 'text' } };
  const field = { name: 'cta', title: 'Guide label' };
  const missing = { ...action, content, boundFields: [{ field, placeholder: true }] };
  assert.ok(renderMailHtml([missing]).includes('<p dir="auto">[Guide label: no value yet]</p>'));
  const valued = { ...missing, boundFields: [{ field, placeholder: false, value: 'Read the guide' }] };
  assert.ok(renderMailHtml([valued]).includes('<p dir="auto">Read the guide</p>'));
  const noLink = { ...missing, content: { ...content, href: undefined } };
  assert.ok(renderMailHtml([noLink]).includes('<p dir="auto">[Guide label: no value yet]</p>'));
});

test('plain text gives a legacy text-mode action its bound words without the website path', () => {
  const block = { ...action, href: '/guide', label: 'Old', binding: { field: 'cta', mode: 'text' } };
  const titles = [{ name: 'cta', title: 'Guide label' }];
  assert.equal(renderMailPlainText({ blocks: [block] }, titles), '[Guide label: no value yet]');
  assert.equal(renderMailPlainText({ blocks: [block], fields: { cta: 'Read now' } }, titles), 'Read now');
});
