// Lab only. The Terminal press right after Email, each time on a freshly loaded page with a slow processor, as in a
// shard with other tests beside it. PRESS=old is the helper on main, PRESS=new the one in this change.
import { test } from 'node:test';
import { PANEL, PICKER, openProduct, q } from '../../../test-support/heading-anchor-page.mjs';
import { pressSurface } from '../../../test-support/mail-frame.mjs';
import { mailBodyIn } from '../../../test-support/mail-frame.mjs';
test('fresh', { timeout: 280000 }, async (st) => {
  const page = await openProduct(st, 1280, 'light', {}, '#specifications');
  const { evaluate, press, select, waitFor, send, ready } = page;
  const item = (v) => `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${v}]`;
  const go = (v) => process.env.PRESS === 'new' ? pressSurface(page, v) : press(item(v));
  let missed = 0, n = 0;
  for (; n < 14; n++) {
    await send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await evaluate('window.old = true');
    await send('Page.reload', {});
    await waitFor('!window.old && document.readyState === "complete"');
    await ready();
    await select('p-see');
    await evaluate(`${q(PICKER)}.scrollIntoView({ block: 'center' })`);
    await send('Emulation.setCPUThrottlingRate', { rate: 4 });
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
    await go('email');
    await waitFor(`!!${mailBodyIn()}.querySelector('[data-block-id="p-see"]')`, 'the email');
    await waitFor(`!!${q(`${PANEL} [data-slot=agility-surface-differences] li`)}`, 'differences');
    await evaluate(`${q(`${PANEL} [data-slot=agility-surface-differences]`)}.scrollIntoView({ block: 'start' })`);
    await evaluate('trace.length = 0');
    await go('tui');
    try { await waitFor(`${q('#tui-preview [data-slot=agility-surface-differences] li')}?.checkVisibility()`, 'T'); }
    catch { missed++; console.log('MISSED', n, await evaluate(state)); }
  }
  console.log('FRESH', process.env.PRESS, 'missed', missed, 'of', n);
});
