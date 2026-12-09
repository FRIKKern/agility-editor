import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const section = (heading) => ({
  id: 'story', type: 'section', layout: { mode: 'place' },
  blocks: [
    { id: 'title', type: 'heading', heading },
    { id: 'read', type: 'action', label: 'Read the guide', href: '/guide', features: ['rounded-borders'] },
  ],
});
const TOGGLE = 'ui-button[aria-label="Email preview"] [data-slot="button"]';

test('optional read-only email preview toggle', { skip }, async (t) => {
  const { evaluate, click, send } = await openChrome(t, ['button', 'segmented-control']);
  await evaluate(`(async () => {
    const { mountMailPreview } = await import('/src/chrome/mail-preview-toggle.js');
    await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
    const [nav, reset, details] = ['nav', 'a', 'div'].map((tag) => document.createElement(tag));
    Object.assign(reset, { id: 'reset', textContent: 'Reset' });
    details.className = 'details';
    nav.append(reset);
    document.querySelector('main').append(nav, details);
    const preview = mountMailPreview(reset, details);
    window.show = preview.sync;
    window.mountMailPreview = mountMailPreview;
    window.q = (selector) => document.querySelector(selector);
    window.state = () => {
      const slot = q(${JSON.stringify(TOGGLE)});
      const region = q('#mail-preview');
      return { expanded: slot.getAttribute('aria-expanded'), controls: slot.getAttribute('aria-controls'),
        hidden: region.hidden, built: !!region.querySelector('[data-slot=agility-mail-preview-panel]'),
        heading: region.querySelector('[data-slot=agility-mail-content] h2')?.textContent ?? null,
        status: region.querySelector('[data-slot=agility-mail-preview-panel] [role=status]')?.textContent ?? null,
        note: region.querySelector(':scope > [role=status]').textContent };
    };
  })()`);

  await t.test('mounts one collapsed, named toggle and builds nothing until opened', async () => {
    await evaluate(`show(${JSON.stringify(section('Saved'))}); show(${JSON.stringify(section('Saved'))})`);
    assert.deepEqual(await evaluate(`[q('#reset').nextElementSibling.matches('ui-button'),
      document.querySelectorAll(${JSON.stringify(TOGGLE)}).length, q('.details').lastElementChild.id]`),
    [true, 1, 'mail-preview']);
    assert.deepEqual(await evaluate('state()'), {
      expanded: 'false', controls: 'mail-preview', hidden: true, built: false, heading: null, status: null, note: '',
    });
    const { nodes } = await send('Accessibility.getFullAXTree');
    assert.ok(nodes.some((node) => node.role?.value === 'button' && node.name?.value === 'Email preview'));
  });

  await t.test('opens on the last synced section, read-only, with no export or selection hooks', async () => {
    await click(TOGGLE);
    assert.equal(await evaluate('document.activeElement.id'), 'mail-preview-heading');
    assert.deepEqual(await evaluate('state()'), {
      expanded: 'true', controls: 'mail-preview', hidden: false, built: true, heading: 'Saved',
      status: 'Email preview ready.', note: '',
    });
    assert.deepEqual(await evaluate(`[...q('#mail-preview').querySelectorAll('ui-button')]
      .map((button) => button.getAttribute('aria-label'))`), ['View HTML source']);
    const regions = (await send('Accessibility.getFullAXTree')).nodes
      .filter((node) => node.role?.value === 'region' && node.name?.value === 'Email preview');
    assert.equal(regions.length, 1, 'the heading names the only Email preview region');
    assert.deepEqual(await evaluate(`[q('#mail-preview').localName, q('#mail-preview').getAttribute('aria-labelledby'),
      q('#mail-preview-heading')?.textContent,
      q('[data-slot=agility-mail-preview-panel]').hasAttribute('aria-label')]`),
    ['section', 'mail-preview-heading', 'Email preview', false]);
  });

  await t.test('follows synced sections only, never later edits to the object it was given', async () => {
    await evaluate(`(() => {
      window.draft = ${JSON.stringify(section('Accepted'))};
      show(draft);
      draft.blocks[0].heading = 'Unsaved';
    })()`);
    assert.equal((await evaluate('state()')).heading, 'Accepted');
    assert.equal(await evaluate('document.activeElement.id'), 'mail-preview-heading');
    await click(TOGGLE);
    await click(TOGGLE);
    assert.equal((await evaluate('state()')).heading, 'Accepted');
    await click(TOGGLE);
    await evaluate(`show(${JSON.stringify(section('Reset'))})`);
    assert.deepEqual(await evaluate('[state().hidden, state().expanded]'), [true, 'false']);
    await click(TOGGLE);
    assert.equal((await evaluate('state()')).heading, 'Reset');
  });

  await t.test('reports a section it cannot copy instead of throwing into the caller', async () => {
    await evaluate(`show({ ...${JSON.stringify(section('Broken'))}, read() {} })`);
    const broken = await evaluate(`[state(), q('[data-slot=agility-mail-preview-panel]').hidden]`);
    assert.deepEqual(broken, [{ expanded: 'true', controls: 'mail-preview', hidden: false, built: true, heading: null,
      status: 'Select a section to preview it as an email.',
      note: 'Could not build the email preview for the saved page.' }, true]);
    await evaluate(`show(${JSON.stringify(section('Recovered'))})`);
    assert.deepEqual(await evaluate(`[state().heading, state().note,
      q('[data-slot=agility-mail-preview-panel]').hidden]`), ['Recovered', '', false]);
  });
  await t.test('multiple previews can use distinct region and heading IDs', async () => {
    assert.deepEqual(await evaluate(`(() => {
      const { toggle, region } = mountMailPreview(q('#reset'), q('.details'), 'secondary-email');
      toggle.slot.click();
      return [toggle.slot.getAttribute('aria-controls'), region.id, region.getAttribute('aria-labelledby'),
        document.activeElement.id];
    })()`), ['secondary-email', 'secondary-email', 'secondary-email-heading', 'secondary-email-heading']);
  });
});
