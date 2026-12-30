import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_STACK_WIDTH_PX } from './mail-compat.js';
import { evaluateMailMatrix } from './mail-matrix.js';
import { renderMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

const clientIds = ['apple-mail', 'gmail-web', 'gmail-mobile', 'outlook-desktop', 'fastmail'];
const open = `<!--[if mso]><table width="${MAIL_STACK_WIDTH_PX}"><tr><td><![endif]-->`;
const close = '<!--[if mso]></td></tr></table><![endif]-->';
const stack = '<table width="100%"' +
  ` style="width: 100%; max-width: ${MAIL_STACK_WIDTH_PX}px"><tr><td><p>News</p></td></tr></table>`;
const html = open + stack + close;
const diagnosticKeys = (findings) => findings.map(({ client, code, path }) => [client, code, path]);

test('evaluates emitted mail HTML with either surface alias', () => {
  const mail = transformWebToMail({
    id: 'issue', type: 'section', blocks: [{ id: 'intro', type: 'paragraph', text: 'News' }],
  });
  const nodes = mail.chunks.flatMap(({ nodes }) => nodes);
  const output = open + renderMailHtml(nodes, { expectedSpec: mail.ledger }) + close;
  const result = evaluateMailMatrix({ html: output, surface: 'email' });
  assert.equal(result.surface, 'email');
  assert.equal(result.ok, true);
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.clients.map(({ client }) => client), clientIds);
  const aliasResult = evaluateMailMatrix({ html: output, surface: 'mail' });
  assert.equal(aliasResult.surface, 'email');
  assert.deepEqual(aliasResult, result);
  assert.deepEqual(evaluateMailMatrix({ html: output }), result);
});

test('assigns deterministic recommendations to message and block feature uses', () => {
  const input = Object.freeze({
    surface: 'mail',
    html,
    features: Object.freeze(['custom-fonts', 'responsive-media-queries', 'custom-fonts']),
    blocks: Object.freeze([
      Object.freeze({ id: 'hero', features: Object.freeze(['rounded-borders', 'background-images']) }),
      Object.freeze({ id: 'action', features: Object.freeze(['rounded-borders']) }),
    ]),
  });
  const before = structuredClone(input);
  const result = evaluateMailMatrix(input);
  assert.equal(result.ok, true);
  assert.deepEqual(input, before);
  assert.deepEqual(result, evaluateMailMatrix(input));
  const outlook = result.clients.find(({ client }) => client === 'outlook-desktop');
  assert.deepEqual(outlook.features, [
    { feature: 'custom-fonts', path: 'features[0]', status: 'fallback' },
    { feature: 'responsive-media-queries', path: 'features[1]', status: 'fallback' },
    { feature: 'rounded-borders', path: 'blocks[0].features[0]', blockId: 'hero', status: 'degraded' },
    { feature: 'background-images', path: 'blocks[0].features[1]', blockId: 'hero', status: 'fallback' },
    { feature: 'rounded-borders', path: 'blocks[1].features[0]', blockId: 'action', status: 'degraded' },
  ]);
  assert.deepEqual(result.warnings.filter(({ client, blockId }) => client === 'outlook-desktop' && blockId === 'hero')
    .map(({ code, recommendation }) => [code, recommendation]), [
    ['mail-feature-degraded', 'Allow square corners and keep labels readable without clipping or rounded borders.'],
    ['mail-feature-fallback',
      'Use a solid token-backed backdrop and move informative imagery to an inline image with alt text.'],
  ]);
  assert.equal(result.warnings.some(({ client }) => client === 'apple-mail'), false);
  outlook.capabilities['custom-fonts'] = 'native';
  outlook.features[0].status = 'native';
  assert.equal(evaluateMailMatrix(input).clients.find(({ client }) => client === 'outlook-desktop')
    .features[0].status, 'fallback');
});

test('requires a static substitute for a declared interactive widget', () => {
  const result = evaluateMailMatrix({ html, blocks: [{ id: 'survey', features: ['interactive-widgets'] }] });
  assert.equal(result.ok, false);
  assert.deepEqual(diagnosticKeys(result.blockers),
    clientIds.map((client) => [client, 'mail-feature-unsupported', 'blocks[0].features[0]']));
  assert.deepEqual(result.warnings, []);
  for (const { blockId, recommendation } of result.blockers) {
    assert.equal(blockId, 'survey');
    assert.equal(recommendation, 'Replace the widget with a static summary and a labelled link to the interaction.');
  }
  assert.equal(evaluateMailMatrix({ html, blocks: [{ id: 'survey' }] }).ok, true);
});
