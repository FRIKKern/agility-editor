// With Heading selected the inspector is sticky. On a short phone it can travel with the dock on the first scroll,
// leaving the Email heading or Desktop entirely under Block content. Measure after the sheet and preview settle.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pressWhenStill } from '../test-support/chrome-env.mjs';
import { openEditor } from '../test-support/details.mjs';
import { EDITOR, SHIFT, keyboard } from '../test-support/dev-editor-tab.mjs';
import { MORE } from '../test-support/reset.mjs';
import { PAINT, is } from './lib/keyboard-journey.mjs';
import { SURFACE, reloadAt } from './lib/preview-dock-probes.mjs';

const HEADING = '#mail-preview-heading';
const DESKTOP = '#mail-preview ui-segmented-control-item[value=desktop]';
const BLOCK = '[data-slot=agility-canvas] [data-block-id=h1][aria-selected=true]';
const READ = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect(), style = getComputedStyle(el);
  const aside = document.querySelector('.inspector'), sheet = aside.getBoundingClientRect();
  const region = document.querySelector('#mail-preview'), box = region.getBoundingClientRect();
  const heading = el.matches('${HEADING}'), gap = heading ? 6 : 4;
  const hits = [0.2, 0.5, 0.8].map((part) => {
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + part * r.height);
    return el.contains(hit) ? 'focus' : aside.contains(hit) ? 'sheet' : 'other';
  });
  return { y: [r.top, r.bottom], sheet: sheet.top, hits, scrollY, inside: region.scrollTop,
    pinned: getComputedStyle(aside).position === 'sticky' && sheet.height > 0,
    ring: el.matches(':focus-visible') && (heading ? style.outlineStyle === 'solid' && style.outlineWidth === '2px'
      : style.boxShadow.includes('4px')),
    clear: r.height > 0 && r.top - gap >= Math.max(0, box.top) && r.bottom + gap <= Math.min(sheet.top, box.bottom)
      && r.left - gap >= box.left && r.right + gap <= box.right };
})()`;

async function settle(tab) {
  for (let i = 0; i < 3; i++) await tab.evaluate(PAINT);
}

/** In little room the surfaces are in More while Web is shown. From More's button, the author opens it on them. */
async function surfacesFromMore({ evaluate, send }) {
  if (!(await evaluate(is(MORE)))) return;
  await keyboard({ send }).press('Enter');
  for (let i = 0; i < 60 && !(await evaluate(is(SURFACE('web')))); i++) await evaluate(PAINT);
}

async function enterEmail(tab, width, height, font, scheme, click) {
  const { send, evaluate } = tab, { press } = keyboard(tab);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await reloadAt(tab, width, height, font);
  await evaluate('document.fonts.ready.then(() => true)');
  await evaluate('scrollTo(0, 0)');
  assert.equal(await evaluate(`${EDITOR}.focusBlock('h1')`), true);
  await settle(tab);
  assert.ok(await evaluate(is(BLOCK)), 'the selected Heading has focus');
  if (click) {
    await evaluate('scrollTo(0, 0)');
    await pressWhenStill(tab, SURFACE('email'), { timeoutMs: 3000 });
  } else {
    // At desktop width the expanded viewport toolbar adds stops before the canvas.
    for (let i = 0; i < 12 && !(await evaluate(is(SURFACE('web')))); i++) {
      await press('Tab', SHIFT);
      await evaluate(PAINT);
      await surfacesFromMore(tab);
    }
    assert.ok(await evaluate(is(SURFACE('web'))), 'Shift+Tab reaches Web');
    await press('ArrowRight');
    await evaluate(PAINT);
    await press('Enter');
  }
  await settle(tab);
  assert.ok(await evaluate(is(HEADING)), 'Email preview receives focus');
  const heading = await evaluate(READ);
  await press('Tab');
  await settle(tab);
  assert.ok(await evaluate(is(DESKTOP)), 'Tab reaches Desktop');
  const desktop = await evaluate(READ);
  await settle(tab);
  assert.deepEqual(await evaluate(READ), desktop, 'the page and the preview have stopped scrolling');
  return { heading, desktop };
}

async function returnToCanvas(tab) {
  const { evaluate } = tab, { press } = keyboard(tab);
  for (let i = 0; i < 6 && !(await evaluate(is(SURFACE('email')))); i++) {
    await press('Tab', SHIFT);
    await evaluate(PAINT);
  }
  assert.ok(await evaluate(is(SURFACE('email'))));
  await press('ArrowLeft');
  await evaluate(PAINT);
  await surfacesFromMore(tab);
  await press('Enter');
  await settle(tab);
  assert.ok(await evaluate(is(BLOCK)), 'Web returns to the selected Heading');
  const field = '.inspector [data-slot=field] :is(input, textarea)';
  for (let i = 0; i < 6 && !(await evaluate(is(field))); i++) {
    await press('Tab');
    await evaluate(PAINT);
  }
  assert.ok(await evaluate(is(field)), 'Tab reaches the inspector field');
  await settle(tab);
  const position = '[scrollY, document.querySelector(".inspector").scrollTop]';
  const at = await evaluate(position);
  await settle(tab);
  assert.deepEqual(await evaluate(position), at);
  await press('Escape');
  await settle(tab);
  assert.ok(await evaluate(is(BLOCK)), 'Escape returns to the selected Heading');
}

test('Email heading and width stay above the selected block’s inspector, with room for the ring', {
  timeout: 120000,
}, async (t) => {
  const tab = await openEditor(t, 320, 'light');
  await tab.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  let stops = 0;
  for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
    for (const scheme of [width === 390 ? 'dark' : 'light']) {
      for (const font of [16, 32]) {
        for (const click of width === 390 ? [false, true] : [false]) {
          const look = `${width}×${height} ${scheme} ${font}px ${click ? 'click' : 'keys'}`;
          const { heading, desktop } = await enterEmail(tab, width, height, font, scheme, click);
          for (const stop of click ? [desktop] : [heading, desktop]) {
            const why = `${look}: ${JSON.stringify(stop)}`;
            assert.ok(stop.pinned && stop.ring && stop.clear, why);
            assert.deepEqual(stop.hits, ['focus', 'focus', 'focus'], why);
            stops++;
          }
          if (!click) await returnToCanvas(tab);
        }
      }
    }
  }
  assert.equal(stops, 14);
});
