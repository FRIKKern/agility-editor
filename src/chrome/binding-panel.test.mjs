import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';

test('BarkUI field binding inspector', { skip }, async (t) => {
  const { click, evaluate, send } = await openChrome(t, ['button', 'select', 'text-field']);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await evaluate(`(async () => {
    const { createBindingPanel } = await import('/src/chrome/binding-panel.js');
    await Promise.all(['ui-button', 'ui-select', 'ui-input', 'ui-field'].map((part) =>
      customElements.whenDefined(part)));
    window.calls = [];
    window.block = { id: 'heading', label: 'Heading', binding: null, compatibleTypes: ['string', 'text'] };
    window.fields = [
      { name: 'title', title: 'Title', type: 'string' },
      { name: 'subtitle', title: 'Subtitle', type: 'text' },
      { name: 'image', title: 'Image', type: 'image' },
    ];
    window.syncPanel = (state = {}) => inspector.sync({ block, fields, ...state });
    window.mountPanel = (binding = null) => {
      calls.length = 0;
      window.inspector = createBindingPanel(document, {
        onBind: (...args) => calls.push(['bind', ...args]),
        onUnbind: (...args) => calls.push(['unbind', ...args]),
        onCreateField: (request) => calls.push(['create', request]),
      });
      document.querySelector('main').replaceChildren(inspector.panel);
      syncPanel({ block: { ...block, binding } });
    };
  })()`);
  const label = (name) => JSON.stringify(name);
  const trigger = (name) => `[data-slot="select-trigger"][aria-label=${label(name)}]`;
  const button = (name) => `ui-button[aria-label=${label(name)}] [data-slot="button"]`;
  const disabled = (name) => evaluate(
    `document.querySelector(${JSON.stringify(button(name))}).hasAttribute('data-disabled')`);
  const summarySelector = '[data-slot="agility-current-binding"]';
  const summary = () => evaluate(`(() => {
    const selection = getSelection();
    selection.selectAllChildren(document.querySelector(${label(summarySelector)}));
    const text = selection.toString();
    selection.removeAllRanges();
    return text;
  })()`);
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

  const readDraft = () => evaluate(
    `[...inspector.panel.querySelectorAll('ui-input input')].map((input) => input.value)`);
  const visibleNameError = () => evaluate(`(() => {
    const field = document.querySelector(${label(nameInput)}).closest('ui-field');
    const error = field.querySelector('ui-field-error');
    return error.getClientRects().length ? error.textContent : '';
  })()`);
  const isExpanded = (name) => evaluate(
    `document.querySelector(${label(trigger(name))}).getAttribute('aria-expanded') === 'true'`);

  await t.test('binds, unbinds, and creates a compatible field for the current block', async () => {
    await evaluate("mountPanel('title')");
    assert.equal(await summary(), 'Heading ↔ Title', 'the field is named by its title');
    assert.equal(await evaluate(`document.querySelector(${label(summarySelector)}).lastElementChild.title`),
      'Title (doc.title)');
    assert.equal(await disabled('Bind field'), true);
    assert.equal(await disabled('Unbind field'), false);
    assert.equal(await disabled('Add field and fill this block'), true);
    const { nodes } = await send('Accessibility.getFullAXTree');
    const hasName = (name) => nodes.some((node) => !node.ignored && node.name?.value === name);
    assert.ok(hasName('Document field') && hasName('Unbind field'));
    assert.ok(!hasName('Field name') && !hasName('Field title') && !hasName('Field type'));

    await click(trigger('Document field'));
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(
      'ui-select[aria-label="Document field"] ui-select-item')].map((item) => item.getAttribute('value'))`),
    ['title', 'subtitle']);
    await click('ui-select[aria-label="Document field"] ui-select-item[value="subtitle"]');
    assert.equal(await disabled('Bind field'), false);
    await click(button('Bind field'));
    await evaluate('syncPanel({ block: { ...block, binding: "subtitle" } })');
    assert.equal(await summary(), 'Heading ↔ Subtitle');
    assert.equal(await disabled('Bind field'), true);
    await click(button('Unbind field'));
    await evaluate('syncPanel({ block: { ...block, binding: null } })');
    assert.equal(await summary(), 'Heading — not bound to a field');
    assert.equal(await disabled('Unbind field'), true);

    await enterText(nameInput, ' image ');
    await enterText(titleInput, ' Standfirst ');
    assert.equal(await disabled('Add field and fill this block'), true);
    await enterText(nameInput, ' standfirst ');
    await click(trigger('Field type'));
    assert.deepEqual(await evaluate(`[...document.querySelectorAll(
      'ui-select[aria-label="Field type"] ui-select-item')].map((item) => item.textContent.trim())`),
    ['Text', 'Long text'], 'field types read as plain words');
    await click('ui-select[aria-label="Field type"] ui-select-item[value="text"]');
    await evaluate('syncPanel({ block: { ...block, binding: null }, readOnly: true })');
    assert.equal(await disabled('Add field and fill this block'), true);
    await evaluate('syncPanel({ block: { ...block, binding: null } })');
    assert.equal(await disabled('Add field and fill this block'), false);
    await click(button('Add field and fill this block'));
    assert.deepEqual(await evaluate('calls'), [
      ['bind', 'heading', 'subtitle'],
      ['unbind', 'heading'],
      ['create', { name: 'standfirst', title: 'Standfirst', type: 'text', bindBlockId: 'heading' }],
    ]);

    await evaluate('syncPanel({ block: { id: "image", label: "Figure", compatibleTypes: ["image"] } })');
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(nameInput)}).value`), '');
    assert.equal(await disabled('Add field and fill this block'), true);
    assert.equal(await summary(), 'Figure — not bound to a field');
    await evaluate('syncPanel({ block: null })');
    assert.equal(await evaluate('inspector.panel.hidden'), true);
  });

  await t.test('clears the submitted draft when schema sync confirms creation on the same block', async () => {
    await evaluate('mountPanel()');
    await enterText(nameInput, 'standfirst');
    await enterText(titleInput, 'Standfirst');
    await click(button('Add field and fill this block'));
    await evaluate('syncPanel()');
    assert.deepEqual(await readDraft(), ['standfirst', 'Standfirst']);
    await evaluate(`syncPanel({
      block: { ...block, binding: 'standfirst' },
      fields: [...fields, { name: 'standfirst', title: 'Standfirst', type: 'string' }],
    })`);
    assert.equal(await summary(), 'Heading ↔ Standfirst');
    assert.deepEqual(await readDraft(), ['', '']);
    assert.equal(await visibleNameError(), '');
    assert.equal(await disabled('Add field and fill this block'), true);
  });

  await t.test('rejects names outside the field identifier syntax', async () => {
    await evaluate('mountPanel()');
    await enterText(titleInput, 'Standfirst');
    for (const invalid of ['9thField', 'two words', 'with-dash', 'doc.title']) {
      await enterText(nameInput, invalid);
      assert.equal(await disabled('Add field and fill this block'), true, invalid);
      assert.match(await visibleNameError(), /letter.*letters, numbers, or underscores/);
    }
    for (const reserved of ['constructor', 'prototype']) {
      await enterText(nameInput, reserved);
      assert.equal(await disabled('Add field and fill this block'), true, reserved);
      assert.equal(await visibleNameError(), 'This field name is reserved.');
    }
    assert.deepEqual(await evaluate('calls'), []);
    await enterText(nameInput, 'Standfirst_2');
    assert.equal(await disabled('Add field and fill this block'), false);
  });

  await t.test('shows a required error for the empty name and a duplicate error for an existing name', async () => {
    await evaluate("mountPanel(); syncPanel({ fields: [...fields, { name: '', type: 'string' }] })");
    assert.equal(await evaluate(`document.querySelector(${label(nameInput)}).checkValidity()`), false);
    assert.equal(await disabled('Add field and fill this block'), true);
    assert.equal(await visibleNameError(), 'Enter a field name.');
    await enterText(nameInput, ' image ');
    await enterText(titleInput, 'Standfirst');
    assert.equal(await disabled('Add field and fill this block'), true);
    assert.equal(await visibleNameError(), 'A field with this name already exists.');
  });

  for (const [reason, state, name] of [
    ['read-only', '{ readOnly: true }', 'Field type'],
    ['without options', '{ fields: [] }', 'Document field'],
    ['on another block', "{ block: { ...block, id: 'another-heading' } }", 'Document field'],
  ]) {
    await t.test(`closes an open picker when synced ${reason}`, async () => {
      await evaluate('mountPanel()');
      await click(trigger(name));
      assert.equal(await isExpanded(name), true);
      await evaluate(`syncPanel(${state})`);
      assert.equal(await isExpanded(name), false);
    });
  }

  await t.test('preserves an unbound block’s field choice when null binding is omitted', async () => {
    await evaluate('mountPanel(); syncPanel({ block: { ...block, binding: null } })');
    await click(trigger('Document field'));
    await click('ui-select[aria-label="Document field"] ui-select-item[value="subtitle"]');
    assert.equal(await disabled('Bind field'), false);
    await evaluate(`(() => {
      const { binding, ...unbound } = block;
      syncPanel({ block: unbound });
    })()`);
    assert.equal(await disabled('Bind field'), false);
    await click(button('Bind field'));
    assert.deepEqual(await evaluate('calls'), [['bind', 'heading', 'subtitle']]);
  });
  await t.test('exposes the binding relationship as words in the accessibility tree', async () => {
    await evaluate("mountPanel('title')");
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: summarySelector });
    const { nodes } = await send('Accessibility.queryAXTree', { nodeId });
    assert.equal(nodes.filter((node) => !node.ignored && node.role?.value === 'StaticText')
      .map((node) => node.name?.value).join(''), 'Heading bound to Title');
    const atomic = await evaluate(`document.querySelector(${label(summarySelector)}).getAttribute('aria-atomic')`);
    assert.equal(atomic, 'true');
  });

  await t.test('wraps long simple and dotted field paths inside the panel at 375px', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 700, deviceScaleFactor: 1, mobile: false });
    await evaluate('mountPanel()');
    for (const binding of [
      'someVeryLongFieldPathWithoutBreaksThatNeedsToWrapAtTheNarrowViewport',
      'site.sections.featured.primary.story.content.metadata.display.headline',
    ]) {
      const { width, pageFits, panelFits, summaryFits } = await evaluate(`(() => {
        syncPanel({ block: { ...block, binding: ${label(binding)} } });
        const panel = inspector.panel;
        const line = panel.querySelector(${label(summarySelector)});
        return {
          width: window.innerWidth,
          pageFits: document.documentElement.scrollWidth === window.innerWidth,
          panelFits: panel.scrollWidth === panel.clientWidth
            && panel.getBoundingClientRect().right <= window.innerWidth,
          summaryFits: line.scrollWidth === line.clientWidth,
        };
      })()`);
      assert.equal(width, 375);
      assert.ok(pageFits && panelFits && summaryFits, `${binding} stays inside the panel and viewport`);
      assert.equal(await summary(), `Heading ↔ ${binding}`, 'a field with no title shows its path');
    }
  });
});
