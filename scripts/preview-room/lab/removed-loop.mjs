import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { INSPECTOR, PANEL, PICKER, dead, openProduct, q } from './heading-anchor-page.mjs';
import { mailBodyIn } from './mail-frame.mjs';
import { findChrome } from '../scripts/lib/chrome.mjs';

const HREF = '#specifications';
const EMAIL = `See the specs — Links to ${HREF}, which has no target in this email. Sent as plain text.`;
const NONE = 'No heading has a link target yet. Give one a link target in its Block content to list it here.';
const TITLE = 'removing a linked heading lists the dead link on the Check page, in Email and in Terminal';

/**
 * One look of "removing a linked heading lists the dead link": each look runs four page checks, so each is its own test
 * file (scripts/dev-heading-anchor-removed-<width>-<scheme>.test.mjs) and node --test can run and shard them apart.
 * @param {number} width @param {'light' | 'dark'} scheme
 */
export function removedLook(width, scheme) {
  test(`${TITLE}, ${width} ${scheme}`, {
    timeout: 300000, skip: !findChrome(),
  }, async (st) => {
    const page = await openProduct(st, width, scheme, { anchor: 'specifications' }, HREF);
    const { evaluate, press, select, check, waitFor, saved, shot, surface, differences, fits } = page;
    ok(!(await check()).includes('no heading on this page'), 'the link starts live');

    // Emptying the Link target takes it away, and the link goes dead until it is back.
    const anchor = `${INSPECTOR} input[name=anchor]`;
    const apply = `${INSPECTOR} ui-button[aria-label=Apply] [data-slot=button]`;
    await select('p-specs');
    await evaluate(`Object.assign(${q(anchor)}, { value: '' }).dispatchEvent(new Event('input', { bubbles: true }))`);
    await press(apply);
    await saved((section) => !Object.hasOwn(section.blocks.find(({ id }) => id === 'p-specs'), 'anchor'));
    ok((await check()).includes(`Action ${dead(HREF)}`), 'an emptied target leaves the link dead');
    await select('p-specs');
    await press(`${INSPECTOR} ui-button[aria-label^="Use #"] [data-slot=button]`);
    await press(apply);
    await saved((section) => section.blocks.find(({ id }) => id === 'p-specs').anchor === 'specifications');
    ok(!(await check()).includes('no heading on this page'), 'and live again once it is back');

    await select('p-specs');
    await press(`${INSPECTOR} ui-button[aria-label="Delete block"] [data-slot=button]`);
    await saved((section) => !section.blocks.some(({ id }) => id === 'p-specs'), 'the heading removed');

    const note = await check();
    ok(note.includes(`Action ${dead(HREF)}`), note);
    await evaluate(`${q('#proof-surfaces')}.scrollIntoView({ block: 'center' })`);
    await fits();
    await shot('11-removed-check');

    // The Action's list has nothing to offer now, and says how to get a heading into it.
    await select('p-see');
    await evaluate(`${q(PICKER)}.scrollIntoView({ block: 'center' })`);
    deepEqual(await evaluate(`[${q(PICKER)}.disabled || ${q(PICKER)}.closest('ui-select').hasAttribute('disabled'),
      ${q(`${INSPECTOR} ui-select[aria-label="Link to a heading"]`)}.closest('ui-field')
        .querySelector('ui-field-description').textContent]`), [true, NONE]);
    await shot('12-removed-picker');

    await evaluate(`(() => {
      const t0 = performance.now(), log = window.trace = [];
      const name = (n) => (n?.closest?.('[role=radio]')?.textContent ?? n?.localName ?? 'window') + '.' + (n?.id ?? '');
      for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click', 'focusin', 'blur', 'valuechange', 'scroll'])
        addEventListener(type, (e) => { log.push([Math.round(performance.now() - t0), type, name(e.target),
          Math.round(e.clientY ?? scrollY)].join(' ')); }, true);
    })()`);
    const state = `JSON.stringify({ trace: trace.slice(-30), value: document.querySelector(
        '[data-slot=agility-surface-bar] ui-segmented-control').value, y: scrollY,
      tui: document.getElementById('tui-preview').hidden, mail: document.getElementById('mail-preview').hidden,
      rows: document.querySelectorAll('#tui-preview [data-slot=agility-surface-differences] li').length,
      focus: document.activeElement.outerHTML.slice(0, 90),
      sw: document.querySelector('[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]')
        .getBoundingClientRect().toJSON(),
      frame: document.querySelector('#mail-preview iframe')?.getBoundingClientRect().toJSON() })`;
    let missed = 0;
    for (let n = 0; n < 15; n++) {
      await surface('email');
      ok((await differences(PANEL)).includes(EMAIL), 'Email lists the dead link');
      await evaluate(`${q(`${PANEL} [data-slot=agility-surface-differences]`)}.scrollIntoView({ block: 'start' })`);
      await fits();
      await evaluate('trace.length = 0');
      const y = await evaluate('scrollY');
      await surface('tui');
      try {
        await waitFor(`${q('#tui-preview [data-slot=agility-surface-differences] li')}?.checkVisibility()`, 'Terminal');
        if (n < 2) console.log('GOT', y, await evaluate(state));
      } catch { missed++; console.log('MISSED', n, y, await evaluate(state)); }
    }
    console.log('LOOP missed', missed, 'of 15');
  });
}
