import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { evaluateMailMatrix } from '../ops/mail-matrix.js';
import { createMailPreviewPanel } from './mail-preview-panel.js';
import { clientSupport, compatibilityCopy, inspectSection } from './mail-preview-view.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const TOP = 'Links to the top of this email. Some mail apps ignore links within a message.';
const section = { id: 'story', type: 'section', blocks: [
  { id: 'intro', type: 'paragraph', text: 'Plain words.' }, { id: 'top', type: 'action', label: 'Up', href: '#story' },
] };
const words = { ...section, blocks: section.blocks.slice(0, 1) };
const { html } = inspectSection(words, undefined, words.blocks);
const DARK = ['dark-mode-token-switching'];
const STRETCH = 'Outlook desktop: The email may stretch across the whole window instead of keeping its width.';
const DARK_FALLBACK = "In dark mode, the app ignores this email's dark colors and may pick its own.";

test('a finding several clients share is said once, in plain words, with the fix under Details', () => {
  const { blockers, warnings } = evaluateMailMatrix({ html, features: DARK });
  const rows = compatibilityCopy([...blockers, ...warnings]);
  deepEqual(rows.map(({ message }) => message), [
    STRETCH,
    "Apple Mail: This email doesn't set a complete dark color scheme, so the app may recolor it.",
    `Gmail, Outlook desktop and Fastmail: ${DARK_FALLBACK}`,
  ]);
  deepEqual(rows.map(({ details }) => details), [
    'Use a one-cell MSO wrapper with a fixed width of at most 600px.',
    'Declare both schemes and pair resolved tokens for text and its backdrop.',
    'Inline resolved defaults for both text and its backdrop without relying on token switching.',
  ]);
  ok(rows.every(({ message }) => !/MSO|token/.test(message)), 'no developer words outside Details');
  const one = compatibilityCopy(warnings.filter(({ client }) => client === 'gmail-web'));
  equal(one[0].message, `Gmail web: ${DARK_FALLBACK}`);
});

test('an unmapped finding keeps its message and recommendation', () => {
  const finding = /** @type {const} */ ({ client: 'fastmail', code: 'new-check', path: 'html',
    message: 'Something new', recommendation: 'Do X.' });
  deepEqual(compatibilityCopy([finding]), [{ message: 'Fastmail: Something new', details: 'Do X.' }]);
});

test('dark-mode blockers keep their support wording and their own row', () => {
  const { warnings } = evaluateMailMatrix({ html, features: DARK });
  const fallback = warnings.find(({ client }) => client === 'fastmail');
  const blocker = { ...fallback, client: /** @type {const} */ ('gmail-web'), code: 'mail-feature-unsupported' };
  deepEqual(compatibilityCopy([blocker, fallback]).map(({ message }) => message), [
    'Gmail web: Does not support automatic dark-mode colors.', `Fastmail: ${DARK_FALLBACK}`,
  ]);
  equal(clientSupport('gmail-web', [blocker], [fallback], true), 'Gmail web: Needs review');
});

test('dark-mode findings alone read as such under Client support, never as limited support', () => {
  const { clients, blockers, warnings } = evaluateMailMatrix({ html, features: DARK });
  deepEqual(clients.map(({ client }) => clientSupport(client, blockers, warnings, true)), [
    'Apple Mail: Dark mode may differ', 'Gmail web: Dark mode may differ', 'Gmail mobile: Dark mode may differ',
    'Outlook desktop: Needs review', 'Fastmail: Dark mode may differ',
  ]);
  const fonts = evaluateMailMatrix({ html, features: [...DARK, 'custom-fonts'] });
  equal(clientSupport('fastmail', fonts.blockers, fonts.warnings, true), 'Fastmail: Limited support');
});

test('beside a Differences from Web list, the panel lists only what mail apps do, each fix behind Details', () => {
  const { document } = new JSDOM('').window;
  const rows = (/** @type {boolean} */ listDifferences) => {
    const panel = createMailPreviewPanel(document, { listDifferences });
    document.body.append(panel.element);
    panel.sync({ section });
    const items = [...panel.element.querySelectorAll('[data-slot=agility-mail-findings] > li')];
    panel.destroy();
    return items.map((item) => [item.querySelector(':scope > span')?.textContent,
      item.querySelector('details > summary')?.textContent ?? null]);
  };
  // Client support ends with its mail apps: no stray row pointing back to the list above.
  const client = ['Gmail and Outlook desktop: Uses a fallback for filled buttons.', 'Details'];
  deepEqual(rows(false), [client]);
  deepEqual(rows(true), [[`Up — ${TOP}`, null], client]);
});

test('mail apps are checked against the email as sent, so a plain page asks nothing of Outlook desktop', () => {
  const { document } = new JSDOM('').window;
  const panel = createMailPreviewPanel(document);
  document.body.append(panel.element);
  const plain = { ...section, blocks: [section.blocks[0]] };
  panel.sync({ section: plain });
  const clients = [...panel.element.querySelectorAll('[data-slot=agility-mail-clients] > li')]
    .map((li) => li.textContent);
  panel.destroy();
  ok(clients.length > 0, 'the clients are listed');
  deepEqual(clients.filter((line) => !line.endsWith(': No issues')), []);
  const { sent, html: stack } = inspectSection(plain, undefined, plain.blocks);
  ok(sent?.includes('<!--[if mso]>') && sent.includes(stack), 'the checked email wraps the stack for Outlook');
  deepEqual(evaluateMailMatrix({ html: sent }).blockers.map(({ code }) => code), []);
  const bare = evaluateMailMatrix({ html: stack }).blockers.map(({ code }) => code);
  deepEqual(bare, ['outlook-mso-wrap'], 'the bare stack is what flagged Outlook desktop before');
});

test('a blocked preview directs the author to where the findings are shown', () => {
  const { document } = new JSDOM('').window;
  const blocked = { ...section, blocks: [{ id: 'link', type: 'link', label: 'Jump', href: 'bad url' }] };
  for (const listDifferences of [false, true]) {
    const panel = createMailPreviewPanel(document, { listDifferences });
    document.body.append(panel.element);
    panel.sync({ section: blocked });
    const text = (selector) => panel.element.querySelector(selector).textContent;
    equal(text('[role=status]'), listDifferences ? 'Email preview unavailable. Fix the issues below.'
      : 'Email preview unavailable. See Differences from Web above.');
    const findings = text('[data-slot=agility-mail-findings]');
    if (listDifferences) ok(findings.includes('the URL is outside the allowed mail URL schemes'));
    else equal(findings, '', 'no stray row under Client support');
    panel.destroy();
  }
});

test('a page with only omitted blocks shows an empty Email state and names the omissions', () => {
  const { document } = new JSDOM('').window;
  const panel = createMailPreviewPanel(document);
  document.body.append(panel.element);
  panel.sync({ section: { ...section, blocks: [{ id: 'rule', type: 'divider' }] } });
  equal(panel.element.querySelector('[role=status]').textContent, 'No blocks to show in email.');
  ok(panel.element.querySelector('[data-slot=agility-mail-sheet]').hasAttribute('hidden'));
  equal(panel.element.querySelector('[data-slot=agility-mail-findings] li > span').textContent,
    'Divider — not sent in email');
  panel.destroy();
});
