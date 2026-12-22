import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { openChrome } from './chrome-test.mjs';
import { FAILED_NEXT } from './preview-region.js';
import { mailBodyIn } from '../../test-support/mail-frame.mjs';
import { backToDifference } from './surface-switch-return-cases.mjs';

test('Back returns to the difference that opened Web', backToDifference);

const skip = findChrome() ? false : 'no Chrome found (set CHROME)';
const section = (heading) => ({
  id: 'story', type: 'section', layout: { mode: 'place' },
  blocks: [
    { id: 'title', type: 'heading', heading, level: 1 },
    { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
  ],
});
const BAR = '[data-slot=agility-surface-bar]';
const item = (value) => `${BAR} ui-segmented-control-item[value="${value}"]`;

test('standalone Web / Email / Terminal surface switch', { skip }, async (t) => {
  const { evaluate, click, send } = await openChrome(t, ['button', 'segmented-control']);
  await evaluate(`(async () => {
    const { mountSurfaceSwitch } = await import('/src/chrome/surface-switch.js');
    await Promise.all(['ui-button', 'ui-segmented-control'].map((part) => customElements.whenDefined(part)));
    const [nav, reset, editor, details] = ['nav', 'a', 'div', 'div'].map((tag) => document.createElement(tag));
    Object.assign(reset, { id: 'reset', href: '#', textContent: 'Reset' });
    nav.append(reset);
    for (const id of ['title', 'intro']) {
      const block = Object.assign(document.createElement('div'), { tabIndex: 0, textContent: id });
      Object.assign(block.dataset, { slot: 'agility-block', blockId: id });
      editor.append(block);
    }
    document.querySelector('main').append(nav, editor, details);
    window.surfaces = mountSurfaceSwitch(nav, details, editor);
    window.q = (selector) => document.querySelector(selector);
    window.state = () => ({
      checked: q('${BAR} ui-segmented-control').value,
      open: ['mail-preview', 'tui-preview'].filter((id) => !q('#' + id).hidden),
      focus: document.activeElement.id || document.activeElement.dataset.blockId
        || (document.activeElement.matches('[role=radio]') ? 'radio:' + document.activeElement.getAttribute('value')
          : document.activeElement.localName),
      status: q('[data-slot=agility-surface-status]').textContent,
    });
    window.settled = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
  })()`);
  /** @param {string} value */
  const choose = async (value) => {
    await click(item(value));
    await evaluate('settled()');
    return evaluate('state()');
  };
  const axNodes = async () => (await send('Accessibility.getFullAXTree')).nodes
    .filter((node) => !node.ignored).map((node) => `${node.role?.value}:${node.name?.value}`);

  await t.test('mounts one named radio group after the nav controls, on Web, building no preview', async () => {
    assert.deepEqual(await evaluate(`[q('#reset').nextElementSibling.matches('${BAR}'),
      document.querySelectorAll('${BAR}').length, document.querySelectorAll('${BAR} ui-select').length,
      q('${BAR} ui-segmented-control').getAttribute('aria-label')]`), [true, 1, 0, 'Preview surface']);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('${BAR} ui-segmented-control-item')]
      .map((node) => [node.getAttribute('role'), node.textContent, node.getAttribute('aria-controls')])`), [
      ['radio', 'Web', 'agility-canvas'], ['radio', 'Email', 'mail-preview'], ['radio', 'Terminal', 'tui-preview'],
    ]);
    assert.deepEqual(await evaluate(`[q('main > div').id, q('[data-slot=agility-mail-preview-panel]'),
      q('[data-slot=agility-tui-preview-panel]')]`), ['agility-canvas', null, null]);
    assert.deepEqual(await evaluate('state()'),
      { checked: 'web', open: [], focus: 'body', status: 'Showing the Web page.' });
    const nodes = await axNodes();
    for (const name of ['radiogroup:Preview surface', 'radio:Web', 'radio:Email', 'radio:Terminal']) {
      assert.equal(nodes.filter((node) => node === name).length, 1, name);
    }
  });

  await t.test('each surface opens only its preview and moves focus to its heading; Web returns it', async () => {
    await evaluate(`surfaces.sync(${JSON.stringify(section('Saved'))})`);
    assert.deepEqual(await choose('email'), { checked: 'email', open: ['mail-preview'],
      focus: 'mail-preview-heading', status: 'Showing the email.' });
    assert.deepEqual(await choose('tui'), { checked: 'tui', open: ['tui-preview'],
      focus: 'tui-preview-heading', status: 'Showing the Terminal view.' });
    assert.deepEqual(await choose('email'), { checked: 'email', open: ['mail-preview'],
      focus: 'mail-preview-heading', status: 'Showing the email.' });
    assert.deepEqual(await choose('web'), { checked: 'web', open: [], focus: 'title',
      status: 'Showing the Web page.' }, 'Web with no selection focuses the first block');
    await evaluate(`q('[data-block-id=intro]').setAttribute('aria-selected', 'true')`);
    await choose('tui');
    assert.deepEqual(await choose('web'), { checked: 'web', open: [], focus: 'intro',
      status: 'Showing the Web page.' }, 'Web returns focus to the selected block');
    const nodes = await axNodes();
    assert.ok(!nodes.some((node) => /^region:(Email|Terminal) preview$/.test(node)), 'Web closes both regions');
  });

  await t.test('the arrow keys change the surface and keep focus in the group; Enter and Space move it', async () => {
    /** @param {string} key @param {string} [code] @param {number} [windowsVirtualKeyCode] */
    const press = async (key, code = key, windowsVirtualKeyCode) => {
      const params = { key, code, windowsVirtualKeyCode, ...key === ' ' ? { text: ' ' } : {} };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...params });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
      await evaluate('settled()');
      return evaluate('state()');
    };
    const right = () => press('ArrowRight', 'ArrowRight', 39);
    const left = () => press('ArrowLeft', 'ArrowLeft', 37);
    await choose('web');
    await evaluate(`q('${item('web')}').focus()`);
    assert.deepEqual(await right(), { checked: 'email', open: ['mail-preview'],
      focus: 'radio:email', status: 'Showing the email.' });
    const nodes = await axNodes();
    assert.equal(nodes.filter((node) => node === 'region:Email preview').length, 1, 'one region, named once');
    assert.deepEqual(await right(), { checked: 'tui', open: ['tui-preview'],
      focus: 'radio:tui', status: 'Showing the Terminal view.' });
    assert.equal((await press('Enter', 'Enter', 13)).focus, 'tui-preview-heading', 'Enter moves focus to the region');
    await evaluate(`q('${item('tui')}').focus()`);
    assert.deepEqual(await left(), { checked: 'email', open: ['mail-preview'],
      focus: 'radio:email', status: 'Showing the email.' });
    assert.equal((await press(' ', 'Space', 32)).focus, 'mail-preview-heading', 'Space moves focus to the region');
    await evaluate(`q('${item('email')}').focus()`);
    assert.deepEqual(await left(), { checked: 'web', open: [], focus: 'radio:web',
      status: 'Showing the Web page.' });
    assert.equal((await press('Enter', 'Enter', 13)).focus, 'intro', 'Enter on Web returns focus to the canvas');
  });

  await t.test('each preview region is a section named once by its heading, with no export or selection hooks',
    async () => {
      await evaluate(`surfaces.sync(${JSON.stringify(section('Saved'))})`);
      for (const [value, id, name] of [['email', 'mail-preview', 'Email'], ['tui', 'tui-preview', 'Terminal']]) {
        await choose(value);
        assert.deepEqual(await evaluate(`(() => {
          const region = q('#${id}');
          const panel = region.querySelector('[data-slot=agility-${id}-panel]');
          return [region.localName, region.parentElement === surfaces.previews.${value}.region.parentElement,
            region.getAttribute('aria-labelledby'), q('#${id}-heading').localName,
            q('#${id}-heading').textContent, region.querySelector(':scope > [role=status]').textContent,
            panel.hidden, panel.hasAttribute('aria-label')];
        })()`), ['section', true, `${id}-heading`, 'h2', `${name} preview`, '', false, false]);
        const nodes = await axNodes();
        assert.equal(nodes.filter((node) => node === `region:${name} preview`).length, 1, `${name}: one region`);
      }
      assert.deepEqual(await evaluate(`[...q('#tui-preview').querySelectorAll('ui-button')]
        .map((button) => button.getAttribute('aria-label'))`), ['Previous block', 'Next block']);
      assert.equal(await evaluate(`q('#tui-preview [data-slot=agility-tui-audit]').textContent`),
        'Keyboard order looks good. Terminal layout looks good.');
      assert.equal(await evaluate(`(() => {
        q('#tui-preview ui-button[aria-label="Next block"] [data-slot=button]').click();
        return q('[data-slot=agility-block][aria-selected=true]').dataset.blockId;
      })()`), 'intro', 'stepping through the terminal preview leaves the canvas selection alone');
      await choose('email');
      assert.deepEqual(await evaluate(`[[...q('#mail-preview').querySelectorAll('ui-button')]
        .filter((button) => !button.closest('ui-dialog-content')).map((button) => button.getAttribute('aria-label')),
        q('#mail-preview [data-slot=agility-mail-preview-panel] [role=status]').textContent]`),
      [['Load images', 'Open at 100%', 'View HTML source'], 'Email preview ready.']);
    });

  await t.test('previews follow saved sections only, never later edits to the object handed over', async () => {
    const heading = `${mailBodyIn()}.querySelector('h1')?.textContent ?? null`;
    const frame = `q('#tui-preview pre')?.textContent ?? ''`;
    await evaluate(`(() => {
      window.draft = ${JSON.stringify(section('Accepted'))};
      surfaces.sync(draft);
      draft.blocks[0].heading = 'Unsaved';
    })()`);
    assert.equal(await evaluate(heading), 'Accepted');
    await choose('tui');
    assert.match(await evaluate(frame), /Accepted/);
    assert.doesNotMatch(await evaluate(frame), /Unsaved/);
    await evaluate(`surfaces.sync(${JSON.stringify(section('Saved while open'))})`);
    assert.match(await evaluate(frame), /Saved while open/);
    await choose('email');
    assert.equal(await evaluate(heading), 'Saved while open');
  });

  await t.test('a section the previews cannot copy shows a note in each and never throws', async () => {
    const notes = `['mail-preview', 'tui-preview'].map((id) => q('#' + id + ' > [role=status]').textContent)`;
    assert.equal(await evaluate(`(() => {
      try { surfaces.sync({ ...${JSON.stringify(section('Broken'))}, read() {} }); return 'ok'; }
      catch (error) { return String(error); }
    })()`), 'ok');
    const email = `Could not build the email preview for the saved page. ${FAILED_NEXT}`;
    assert.deepEqual(await evaluate(notes), [email, '']);
    assert.deepEqual(await evaluate(`[q('[data-slot=agility-mail-preview-panel]').hidden,
      q('[data-slot=agility-mail-preview-panel] [role=status]').textContent]`),
    [true, 'Select a section to preview it as an email.'], 'the failed section leaves no stale email behind');
    await choose('tui');
    assert.deepEqual(await evaluate(notes), [email,
      `Could not build the terminal preview for the saved page. ${FAILED_NEXT}`]);
    assert.deepEqual(await evaluate(`[q('[data-slot=agility-tui-preview-panel]').hidden,
      q('#tui-preview pre').textContent]`), [true, ''], 'the failed section leaves no stale frame behind');
    assert.equal(await evaluate('state().status'), 'Showing the Terminal view.');
    await evaluate(`surfaces.sync(${JSON.stringify(section('Recovered'))})`);
    assert.equal((await evaluate(notes))[1], '');
    assert.match(await evaluate(`q('#tui-preview pre').textContent`), /Recovered/);
    await choose('email');
    assert.deepEqual(await evaluate(notes), ['', ''], 'a hidden region recomputes its note when it opens');
    assert.equal(await evaluate(`${mailBodyIn()}.querySelector('h1').textContent`), 'Recovered');
  });
});
