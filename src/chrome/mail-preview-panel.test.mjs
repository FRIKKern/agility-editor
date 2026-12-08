import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { inspectSection } from './mail-preview-view.js';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const markup = '<img src="/preview-probe">';
const section = {
  id: 'story', type: 'section', preheader: markup + ' Trail notes.'.repeat(12) + '\u200b',
  layout: { mode: 'place' },
  blocks: [
    { id: 'heading', type: 'heading', heading: markup },
    { id: 'read', type: 'action', label: 'Read the guide', href: '/guide', features: ['rounded-borders'] },
    { id: 'image', type: 'figure', alt: 'Trail map', src: '/preview-probe', intent: { fallbackKind: 'linked-image' } },
  ],
};
const intro = { id: 'intro', type: 'heading', heading: 'Intro', anchor: 'chapter' };
const jump = { id: 'jump', type: 'action', label: 'Read more', href: '#chapter' };
const conflict = {
  id: 'story', type: 'section', blocks: [intro, { ...intro, id: 'second' }, { ...jump, href: 'bad url' }],
};

test('BarkUI email preview panel', { skip }, async (t) => {
  const { evaluate, click, send } = await openChrome(t, ['button', 'segmented-control']);
  await evaluate(`(async () => {
    const { createMailPreviewPanel } = await import('/src/chrome/mail-preview-panel.js');
    await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
    const freeze = (value) => {
      if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
      return value;
    };
    window.section = ${JSON.stringify(section)};
    window.exports = [];
    window.selections = [];
    window.mount = (options) => createMailPreviewPanel(document, options);
    window.panel = mount({ onSelectBlock: id => selections.push(id), onExportHtml: result => exports.push(result) });
    document.querySelector('main').append(panel.element);
    window.sync = (state = {}) => panel.sync(freeze({ section, ...state }));
    window.q = (selector, root = panel.element) => root.querySelector(selector);
    window.part = (name, root) => q('[data-slot=agility-mail-' + name + ']', root);
    const button = (label) => q('ui-button[aria-label="' + label + '"] [data-slot="button"]');
    window.exportSlot = button('Export email HTML');
    window.sourceSlot = button('View HTML source');
  })()`);

  const choice = (value) => `ui-segmented-control-item[value="${value}"]`;
  const copy = (name) => evaluate(`part('${name}').textContent`);
  const controls = () => evaluate(`[exportSlot.hasAttribute('data-disabled'), q('[role=status]').textContent,
    exportSlot.title]`);
  const exportHtml = () => evaluate('exportSlot.click(); exports.splice(0)');
  const disclosure = () => evaluate('[q("pre").hidden, sourceSlot.getAttribute("aria-expanded")]');
  const { checkpoint: { sheets }, html } = inspectSection(section, undefined, section.blocks);

  await t.test('shows preview copy, landmarks, and source disclosure', async () => {
    assert.deepEqual(await controls(), [
      true, 'Select a section to preview it as an email.', 'Select a section to export email HTML',
    ]);
    const disabled = 'panel.element.querySelectorAll("ui-segmented-control[disabled]").length';
    assert.equal(await evaluate(disabled), 2);
    await evaluate('sync()');
    assert.equal(await evaluate(disabled), 0);
    assert.deepEqual(await controls(), [false, 'Email preview ready to export.', 'Export email HTML']);
    assert.deepEqual(await evaluate(`[q('h3', part('sheet')).textContent, q('h2').textContent, q('img, a'),
      performance.getEntriesByName(location.origin + '/preview-probe').length]`),
    ['Desktop preview (600 px)', markup, null, 0]);
    assert.equal(await copy('snippet'), 'Inbox preview: ' + sheets.desktop.snippet.text);
    assert.match(await copy('content'), /Image: Trail map/);
    assert.match(await copy('budget'), /^Gmail message size: [\d.]+ KB of 100 KB · Won’t be clipped$/);
    assert.match(await copy('clients'), /Apple Mail: No issues/);
    const review = await copy('findings');
    for (const text of ['single-column stack', 'Partially supports rounded corners.',
      'Inbox preview text ends with hidden spacer characters.', 'Uses linked image as an email fallback.']) {
      assert.ok(review.includes(text), text);
    }
    const { nodes } = await send('Accessibility.getFullAXTree');
    for (const [role, name] of [['radiogroup', 'Preview width'], ['radiogroup', 'Dark-mode checks'],
      ['button', 'Export email HTML'], ['button', 'View HTML source'], ['region', 'Email preview'],
      ['region', 'Email content preview'], ['region', 'Email checks'], ['list', 'Email checks to review']]) {
      assert.ok(nodes.some((node) => node.role?.value === role && node.name?.value === name), name);
    }
    assert.deepEqual(await disclosure(), [true, 'false']);
    await click('ui-button[aria-label="View HTML source"] [data-slot="button"]');
    assert.deepEqual(await disclosure(), [false, 'true']);
    assert.deepEqual(await evaluate('[q("pre").textContent, q("pre").childElementCount]'), [html, 0]);
    await evaluate('sourceSlot.click()');
    assert.deepEqual(await disclosure(), [true, 'false']);
    assert.deepEqual(await exportHtml(), [{ html, valid: true }]);
  });

  await t.test('exports a section-id anchor and rejects conflicts with invalid URLs', async () => {
    await evaluate(`sync({ section: ${JSON.stringify(conflict)} })`);
    assert.match(await copy('findings'), /multiple targets.*allowed mail URL schemes/);
    assert.equal(await evaluate('q("pre").textContent'), '');
    assert.deepEqual(await exportHtml(), [{ html: '', valid: false }]);

    const unique = { ...conflict, blocks: [{ ...intro, anchor: 'story' }, { ...jump, href: '#story' }] };
    await evaluate(`sync({ section: ${JSON.stringify(unique)} })`);
    const previewHtml = await evaluate('q("pre").textContent');
    assert.equal(previewHtml.match(/ id="story"/g)?.length, 1);
    assert.equal(await evaluate('q("h2").textContent'), intro.heading);
    assert.deepEqual(await controls(), [false, 'Email preview ready to export.', 'Export email HTML']);
    assert.deepEqual(await exportHtml(), [{ html: previewHtml, valid: true }]);
  });

  await t.test('keeps owned controls usable in read-only mode', async () => {
    await evaluate('sync({ readOnly: true }); exportSlot.click()');
    assert.deepEqual(await controls(), [
      true, 'Email preview ready. Export is disabled in read-only mode.', 'Export is disabled in read-only mode',
    ]);
    const [text, slot, host, message] = await evaluate(`(() => {
      const slot = q('[title="Select block read on the canvas"]');
      slot.click();
      const host = slot.parentElement;
      return [slot.textContent, slot.ariaLabel, host.ariaLabel, host.previousElementSibling.textContent];
    })()`);
    assert.equal(text, 'Select block');
    assert.match(message, /^Block read: Outlook desktop: Partially supports rounded corners\./);
    assert.equal(slot, 'Select block read: ' + message.slice('Block read: '.length));
    assert.equal(host, slot);
    assert.deepEqual(await evaluate(`(() => {
      const other = mount().element;
      panel.element.after(other);
      const width = q('[aria-label="Preview width"]');
      const dark = q('[aria-label="Dark-mode checks"]');
      const field = dark.parentNode;
      width.remove();
      other.append(dark);
      for (const [control, value] of [[width, 'mobile'], [dark, 'on']]) {
        control.dispatchEvent(new CustomEvent('valuechange', { detail: { value } }));
      }
      const result = [part('sheet').style.maxWidth, part('dark-note').hidden];
      panel.element.prepend(width);
      field.append(dark);
      other.remove();
      return result;
    })()`), ['600px', true]);
    await click(choice('mobile'));
    assert.equal(await evaluate('part("sheet").style.maxWidth'), '375px');
    assert.equal(await copy('snippet'), 'Inbox preview: ' + sheets.mobile.snippet.text);
    await click(choice('on'));
    assert.equal(await evaluate('part("dark-note").hidden'), false);
    assert.equal(await copy('dark-note'), 'Dark-mode color contrast could not be checked for this preview.');
    await evaluate(`sync({ darkModeSpec: { blocks: [] } })`);
    assert.equal(await evaluate('part("dark-note").hidden'), true);
    assert.match(await copy('findings'), /Uses a fallback for automatic dark-mode colors/);
    await click(choice('off'));
    assert.doesNotMatch(await copy('findings'), /automatic dark-mode colors/);
    assert.deepEqual(await evaluate('[exports, selections.splice(0)]'), [[], ['read']]);
  });

  await t.test('ignores moved, detached and superseded buttons', async () => {
    assert.deepEqual(await evaluate(`(() => {
      sync();
      const other = mount().element;
      panel.element.after(other);
      const select = q('[title="Select block read on the canvas"]');
      const buttons = [exportSlot, sourceSlot, select];
      const code = q('pre');
      const press = (b) => {
        b.click();
        if (!code.hidden) throw new Error('Source button reacted outside its container');
      };
      const move = (node, parent, b) => {
        const original = node.parentElement;
        parent.append(node);
        press(b);
        original.append(node);
      };
      for (const b of buttons) {
        move(b, b.parentElement.parentElement, b);
        move(b.parentElement, part('content'), b);
      }
      const row = select.closest('li');
      const controls = part('controls');
      const source = part('source');
      const findings = part('findings');
      move(row, part('findings', other), select);
      for (const [mount, name, button, moved] of [
        [findings.firstElementChild, 'findings', select, [row]],
        [row, 'findings', select, [select.parentNode, select]],
        [controls, 'controls', exportSlot, [exportSlot.parentNode, exportSlot]],
        [source, 'source', sourceSlot, [sourceSlot.parentNode, sourceSlot, code]],
      ]) {
        mount.append(other);
        for (const node of moved) move(node, part(name, other), button);
      }
      panel.element.append(other);
      for (const [node, button] of [[controls, exportSlot], [source, sourceSlot], [part('sheet'), sourceSlot],
        [findings, select], [q('[aria-label="Email checks"]'), select]]) {
        move(node, other, button);
      }
      panel.element.after(other);
      panel.element.remove();
      buttons.forEach(press);
      other.before(panel.element);
      sync();
      findings.append(row);
      press(select);
      row.remove();
      other.remove();
      return [exports, selections];
    })()`), [[], []]);
  });

  await t.test('describes clipped, invalid, and missing email', async () => {
    await evaluate(`sync({ section: { ...section, blocks: Array.from({ length: 30 }, (_, i) => ({
      type: 'paragraph', id: 'p' + i, text: 'é'.repeat(1800),
    })) } })`);
    assert.match(await copy('budget'), /May be clipped in Gmail/);
    await evaluate(`sync({ section: { ...section, blocks: [
      { id: 'widget', type: 'widget', features: ['interactive-widgets'] },
    ] } }); exportSlot.click()`);
    assert.match(await copy('findings'), /Block widget: this block type has no mail representation/);
    assert.match(await copy('findings'), /Does not support interactive controls/);
    assert.equal(await copy('budget'), 'Gmail message size unavailable until preview is ready.');
    assert.deepEqual(await controls(), [true, 'Email preview unavailable. Fix the issues below to export.',
      'Fix the issues below before exporting email HTML']);
    for (const state of ['undefined', 'null', '{ section: { type: "section", id: "sparse", blocks: Array(2) } }']) {
      await evaluate(`panel.sync(Object.freeze(${state}))`);
      assert.equal((await controls())[0], true);
      assert.doesNotMatch(await evaluate('panel.element.textContent'), /undefined/);
    }
    await evaluate('panel.destroy(); panel.destroy(); sync(); exportSlot.click(); sourceSlot.click()');
    assert.deepEqual(await evaluate('[panel.element.isConnected, q("pre").textContent, exports]'), [false, '', []]);
  });
});
