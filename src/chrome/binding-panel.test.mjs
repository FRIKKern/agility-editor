import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

test('BarkUI binding, unbinding, and compatible field creation follow the current block', { skip }, async (t) => {
  const { click, evaluate, send } = await openChrome(t, ['button', 'select', 'text-field']);
  await evaluate(`(async () => {
    const { createBindingPanel } = await import('/src/chrome/binding-panel.js');
    await Promise.all(['ui-button', 'ui-select', 'ui-input', 'ui-field'].map((part) =>
      customElements.whenDefined(part)));
    window.calls = [];
    window.inspector = createBindingPanel(document, {
      onBind: (...args) => calls.push(['bind', ...args]),
      onUnbind: (...args) => calls.push(['unbind', ...args]),
      onCreateField: (request) => calls.push(['create', request]),
    });
    window.block = { id: 'heading', label: 'Heading', binding: 'title', compatibleTypes: ['string', 'text'] };
    window.fields = [
      { name: 'title', title: 'Title', type: 'string' },
      { name: 'subtitle', title: 'Subtitle', type: 'text' },
      { name: 'image', title: 'Image', type: 'image' },
    ];
    window.syncPanel = (state = {}) => inspector.sync({ block, fields, ...state });
    document.querySelector('main').append(inspector.panel);
    syncPanel();
  })()`);
  const label = (name) => JSON.stringify(name);
  const trigger = (name) => `[data-slot="select-trigger"][aria-label=${label(name)}]`;
  const button = (name) => `ui-button[aria-label=${label(name)}] [data-slot="button"]`;
  const disabled = (name) => evaluate(
    `document.querySelector(${JSON.stringify(button(name))}).hasAttribute('data-disabled')`);
  const summary = () => evaluate('document.querySelector(\'[data-slot="agility-current-binding"]\').textContent');
  const nameInput = 'input[aria-label="Field name"]';
  const titleInput = 'input[aria-label="Field title"]';
  async function enterText(selector, value) {
    await evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      input.focus();
      input.select();
    })()`);
    await send('Input.insertText', { text: value });
  }

  assert.equal(await summary(), 'Heading ↔ doc.title');
  assert.equal(await disabled('Bind field'), true);
  assert.equal(await disabled('Unbind field'), false);
  assert.equal(await disabled('Create and bind field'), true);
  const { nodes } = await send('Accessibility.getFullAXTree');
  for (const [role, name] of [['combobox', 'Document field'], ['combobox', 'Field type'],
    ['textbox', 'Field name'], ['textbox', 'Field title'], ['button', 'Unbind field']]) {
    assert.ok(nodes.some((node) => node.role?.value === role && node.name?.value === name), `${role}: ${name}`);
  }

  await click(trigger('Document field'));
  assert.deepEqual(await evaluate(`[...document.querySelectorAll(
    'ui-select[aria-label="Document field"] ui-select-item')].map((item) => item.getAttribute('value'))`),
  ['title', 'subtitle']);
  await click('ui-select[aria-label="Document field"] ui-select-item[value="subtitle"]');
  assert.equal(await disabled('Bind field'), false);
  await click(button('Bind field'));
  await evaluate('syncPanel({ block: { ...block, binding: "subtitle" } })');
  assert.equal(await summary(), 'Heading ↔ doc.subtitle');
  assert.equal(await disabled('Bind field'), true);
  await click(button('Unbind field'));
  await evaluate('syncPanel({ block: { ...block, binding: null } })');
  assert.equal(await summary(), 'Heading ↔ Unbound');
  assert.equal(await disabled('Unbind field'), true);

  await enterText(nameInput, ' image ');
  await enterText(titleInput, ' Standfirst ');
  assert.equal(await disabled('Create and bind field'), true);
  await enterText(nameInput, ' standfirst ');
  await click(trigger('Field type'));
  await click('ui-select[aria-label="Field type"] ui-select-item[value="text"]');
  await evaluate('syncPanel({ block: { ...block, binding: null }, readOnly: true })');
  assert.equal(await disabled('Create and bind field'), true);
  await evaluate('syncPanel({ block: { ...block, binding: null } })');
  assert.equal(await disabled('Create and bind field'), false);
  await click(button('Create and bind field'));
  assert.deepEqual(await evaluate('calls'), [
    ['bind', 'heading', 'subtitle'],
    ['unbind', 'heading'],
    ['create', { name: 'standfirst', title: 'Standfirst', type: 'text', bindBlockId: 'heading' }],
  ]);

  await evaluate('syncPanel({ block: { id: "image", label: "Figure", compatibleTypes: ["image"] } })');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(nameInput)}).value`), '');
  assert.equal(await disabled('Create and bind field'), true);
  assert.equal(await summary(), 'Figure ↔ Unbound');
  await evaluate('syncPanel({ block: null })');
  assert.equal(await evaluate('inspector.panel.hidden'), true);
});
