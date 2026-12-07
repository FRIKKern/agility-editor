import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GMAIL_CLIP_LIMIT_BYTES, MAIL_STACK_WIDTH_PX } from './mail-compat.js';
import { evaluateMailMatrix } from './mail-matrix.js';
import { renderMailHtml } from './mail-render.js';
import { transformWebToMail } from './mail-transform.js';

const clientIds = ['apple-mail', 'gmail-web', 'gmail-mobile', 'outlook-desktop', 'fastmail'];
const gmailIds = ['gmail-web', 'gmail-mobile'];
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

test('reports correct capability rows even without requested features', () => {
  const { clients } = evaluateMailMatrix({ html });
  const expected = {
    'custom-fonts': ['native', 'fallback', 'fallback', 'fallback', 'fallback'],
    'responsive-media-queries': ['native', 'native', 'degraded', 'fallback', 'native'],
    'mso-vml': ['fallback', 'fallback', 'fallback', 'native', 'fallback'],
    'mso-conditional-wrappers': ['fallback', 'fallback', 'fallback', 'native', 'fallback'],
    'rounded-borders': ['native', 'native', 'native', 'degraded', 'native'],
    'dark-mode-token-switching': ['native', 'fallback', 'fallback', 'fallback', 'fallback'],
    'background-images': ['native', 'native', 'degraded', 'fallback', 'native'],
    'interactive-widgets': Array(5).fill('unsupported'),
  };
  for (const { capabilities, features } of clients) {
    assert.deepEqual(Object.keys(capabilities).sort(), Object.keys(expected).sort());
    assert.deepEqual(features, []);
  }
  for (const [feature, row] of Object.entries(expected)) {
    assert.deepEqual(clients.map(({ capabilities }) => capabilities[feature]), row, feature);
  }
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

test('keeps the fluid table as the fallback for the Outlook-only wrapper', () => {
  const result = evaluateMailMatrix({ html, features: ['mso-conditional-wrappers', 'mso-vml'] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings.map(({ client, feature }) => [client, feature]),
    clientIds.filter((client) => client !== 'outlook-desktop')
      .flatMap((client) => [[client, 'mso-conditional-wrappers'], [client, 'mso-vml']]));
  assert.equal(result.warnings[0].recommendation,
    'Keep the fluid content table outside the MSO-only wrapper comments.');
  assert.equal(result.warnings[1].recommendation,
    'Keep VML in MSO conditionals and provide equivalent content in ordinary HTML.');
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

test('checks Apple Mail dark-token setup when requested and advises inline defaults elsewhere', () => {
  const result = evaluateMailMatrix({ html, features: ['dark-mode-token-switching'] });
  assert.equal(result.ok, true);
  assert.deepEqual(diagnosticKeys(result.warnings), [
    ['apple-mail', 'apple-mail-dark-tokens', 'html.head'],
    ...clientIds.slice(1).map((client) => [client, 'mail-feature-fallback', 'features[0]']),
  ]);
  assert.match(result.warnings[0].recommendation, /pair resolved tokens/);
  assert.match(result.warnings[1].recommendation, /Inline resolved defaults/);
});

test('paired Apple Mail dark tokens leave only fallback warnings', () => {
  const ink = ['#', 'eee'].join('');
  const paper = ['#', '222'].join('');
  const styleTag = 'style';
  const head = `<meta name="color-scheme" content="light dark"><${styleTag}>` +
    `:root { --bark-ink: ${ink}; --ui-paper: ${paper}; }` +
    '@media (prefers-color-scheme: dark) { p { color: var(--bark-ink); background-color: var(--ui-paper); } }' +
    `</${styleTag}>`;
  const result = evaluateMailMatrix({ html: head + html, features: ['dark-mode-token-switching'] });
  assert.equal(result.ok, true);
  assert.deepEqual(diagnosticKeys(result.warnings),
    clientIds.slice(1).map((client) => [client, 'mail-feature-fallback', 'features[0]']));
});

test('Gmail accepts the exact clip limit and blocks one extra UTF-8 byte on both clients', () => {
  assert.equal(GMAIL_CLIP_LIMIT_BYTES, 102_400);
  const prefix = html.replace('News', '猫🐕');
  const padded = prefix + ' '.repeat(GMAIL_CLIP_LIMIT_BYTES - Buffer.byteLength(prefix));
  assert.ok(padded.length < GMAIL_CLIP_LIMIT_BYTES);
  for (const delta of [-1, 0, 1]) {
    const sample = delta < 0 ? padded.slice(0, -1) : padded + ' '.repeat(delta);
    const result = evaluateMailMatrix({ html: sample });
    assert.equal(result.ok, delta <= 0);
    assert.deepEqual(result.gmail, {
      bytes: GMAIL_CLIP_LIMIT_BYTES + delta, limitBytes: GMAIL_CLIP_LIMIT_BYTES,
      remainingBytes: 0 - delta, clipped: delta > 0,
    });
    assert.deepEqual(diagnosticKeys(result.blockers),
      delta > 0 ? gmailIds.map((client) => [client, 'gmail-clip', 'html']) : []);
  }
});

test('blocks an out-of-range stack, unsafe cells and an invalid Outlook wrapper', () => {
  assert.equal(MAIL_STACK_WIDTH_PX, 600);
  const cap = `max-width: ${MAIL_STACK_WIDTH_PX}px`;
  assert.equal(evaluateMailMatrix({ html: html.replace(cap, 'max-width: 540px') }).ok, true);
  const wide = html.replace(cap, `max-width: ${MAIL_STACK_WIDTH_PX + 1}px`);
  for (const sample of [wide, html.replace(cap, 'max-width: 100%'), html.replace('</td></tr></table>' + close,
    '</td><td>Another cell</td></tr></table>' + close)]) {
    const result = evaluateMailMatrix({ html: sample });
    assert.equal(result.stackWidthLimitPx, MAIL_STACK_WIDTH_PX);
    assert.equal(result.ok, false);
    assert.deepEqual(diagnosticKeys(result.blockers), [['all', 'mail-safe-stack', 'html.body']]);
    assert.match(result.blockers[0].recommendation, /600px/);
  }
  for (const sample of [stack, html.replace(`width="${MAIL_STACK_WIDTH_PX}"`, `width="${MAIL_STACK_WIDTH_PX + 1}"`)]) {
    const result = evaluateMailMatrix({ html: sample });
    assert.equal(result.ok, false);
    assert.deepEqual(diagnosticKeys(result.blockers), [['outlook-desktop', 'outlook-mso-wrap', 'html.body']]);
  }
});

test('rejects malformed checkpoints and undeclared feature names with source paths', () => {
  assert.deepEqual(diagnosticKeys(evaluateMailMatrix(null).blockers), [['all', 'mail-matrix-input', 'input']]);
  const badSurface = evaluateMailMatrix({ surface: 'web', html });
  assert.equal(badSurface.surface, null);
  assert.deepEqual(diagnosticKeys(badSurface.blockers), [['all', 'mail-surface', 'surface']]);
  assert.deepEqual(diagnosticKeys(evaluateMailMatrix({ html, blocks: {} }).blockers),
    [['all', 'mail-block-list', 'blocks']]);
  assert.deepEqual(diagnosticKeys(evaluateMailMatrix({}).blockers), [['all', 'mail-html', 'html']]);
  const malformed = '<' + 'x'.repeat(GMAIL_CLIP_LIMIT_BYTES);
  const result = evaluateMailMatrix({
    html: malformed, features: ['constructor'], blocks: [
      { id: 'a', features: 'custom-fonts' }, { id: 'a' }, { id: '' }, { id: 'b', features: new Array(1) },
    ],
  });
  assert.equal(result.ok, false);
  assert.deepEqual(diagnosticKeys(result.blockers), [
    ['all', 'mail-feature', 'features[0]'],
    ['all', 'mail-feature-list', 'blocks[0].features'],
    ['all', 'mail-block-id', 'blocks[1]'],
    ['all', 'mail-block-id', 'blocks[2]'],
    ['all', 'mail-feature', 'blocks[3].features[0]'],
    ['all', 'mail-html', 'html'],
    ...gmailIds.map((client) => [client, 'gmail-clip', 'html']),
  ]);
});

test('rejects checkpoint and list accessors without calling them', () => {
  const getter = { get() { assert.fail('getter called'); } };
  const check = (input, findings) => {
    const { blockers } = evaluateMailMatrix(input);
    assert.deepEqual(diagnosticKeys(blockers), findings.map(([code, path]) => ['all', code, path]));
  };
  check(Object.defineProperty({ html }, 'surface', getter), [['mail-surface', 'surface']]);
  check(Object.defineProperties({}, { features: getter, blocks: getter, html: getter }), [
    ['mail-feature-list', 'features'], ['mail-block-list', 'blocks'], ['mail-html', 'html'],
  ]);

  const slots = { 0: getter, entries: getter };
  const features = Object.defineProperties([], slots);
  const blocks = Object.defineProperties([
    null, Object.defineProperty({}, 'id', getter), Object.defineProperty({ id: 'hero' }, 'features', getter),
  ], slots);
  check({ html, features, blocks }, [
    ['mail-feature', 'features[0]'], ['mail-block-id', 'blocks[0]'],
    ['mail-block-id', 'blocks[1]'], ['mail-feature-list', 'blocks[2].features'],
  ]);
});
