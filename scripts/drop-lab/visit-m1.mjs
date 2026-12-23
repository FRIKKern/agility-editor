// The heading's part of dev-m1-draft, again and again, with every frame and every press written down: why does the press
// on Apply miss? Every other round on a processor four times slower. Not a test of right or wrong.
import { test } from 'node:test';
import { createM1Page } from '../../src/model/m1-page.js';
import { openEditor } from '../../test-support/details.mjs';
import { EDITOR, until } from '../../test-support/dev-editor-tab.mjs';

const PANEL = '[data-slot=agility-block-inspector]', APPLY = `${PANEL} ui-button[aria-label=Apply] [data-slot=button]`;
const VALUES = { heading: 'A page that ships its proof', level: 2 };
const field = (name) => `document.querySelector('${PANEL} [name=${name}]')`;
const RECORD = `(() => {
  const log = window.frames_ = []; let was = '', n = 0; const zero = performance.now(), ms = () => Math.round(performance.now() - zero);
  const box = (node) => { const r = node?.getBoundingClientRect(); return r ? [r.top, r.bottom].map(Math.round) : null; };
  const name = (t) => t?.closest?.('[aria-label]')?.getAttribute('aria-label') ?? t?.closest?.('[data-slot]')?.dataset.slot ?? t?.nodeName;
  const look = () => {
    const s = document.querySelector('.inspector'), a = document.querySelector('${APPLY}'), e = ${EDITOR}, r = a?.getBoundingClientRect();
    const now = JSON.stringify({ page: Math.round(scrollY), sheet: box(s), inside: Math.round(s.scrollTop), high: s.scrollHeight, max: s.style.maxHeight,
      open: s.hasAttribute('data-open'), low: s.hasAttribute('data-low'), foot: document.querySelector('[data-slot=agility-line-actions]')?.style.bottom, editorEnd: box(e)?.[1],
      apply: box(a), dim: a?.hasAttribute('data-disabled'), over: r?.width ? name(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) : '', focus: name(document.activeElement),
      chosen: e.selected.join(), saving: e.getAttribute('draft-saving'), rev: e.rev, bar: document.querySelector('[data-slot=agility-said-line]')?.innerText });
    if (now !== was) log.push(n + ' (' + ms() + ' ms) ' + now); was = now; n++; requestAnimationFrame(look);
  };
  const real = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (...a) { log.push(n + ' -- scrollIntoView ' + name(this)); return real.apply(this, a); };
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(type, (e) => log.push(n + ' (' + ms() + ' ms) -- ' + type + ' on ' + name(e.target) + ' at ' + Math.round(e.clientX) + ',' + Math.round(e.clientY)), true);
  for (const type of ['bp-agility:ops', 'bp-agility:error']) ${EDITOR}.addEventListener(type, (e) => log.push(n + ' -- ' + type + ' ' + JSON.stringify(e.detail).slice(0, 160)));
  look();
})()`;

test('m1', { timeout: 840000 }, async (t) => {
  const tab = await openEditor(t, 1280, 'light', (section) => {
    for (const key of Object.keys(section)) delete section[key];
    Object.assign(section, createM1Page());
  });
  const { send, evaluate, click, draft } = tab, origin = await evaluate('location.origin'), start = await draft();
  let bad = 0;
  for (let round = 1; round <= 24; round++) {
    await send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const { rev } = await draft();
    const put = await fetch(new URL('/api/draft', origin), { method: 'PUT', body: JSON.stringify({ ...start, rev }) });
    if (put.status !== 200) { t.diagnostic(`round ${round}: the page could not be put back, ${put.status}`); continue; }
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.stale = true');
    await send('Page.navigate', { url: `${origin}/` });
    await until(() => evaluate(`!window.stale && document.readyState === 'complete' && ${EDITOR}?.readOnly === false && !!${EDITOR}.section`).catch(() => false), 'the page', 20000);
    if (round % 2 === 0) await send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await evaluate(RECORD);
    const at = await evaluate(`(() => { const { x, y, width, height } = document.querySelector('bp-agility [data-block-id=h1]').getBoundingClientRect();
      const style = getComputedStyle(document.querySelector('[data-slot=agility-canvas]'));
      return { x: x + width / 2, y: y + height / 2, track: parseFloat(style.gridTemplateColumns) + parseFloat(style.columnGap) }; })()`);
    const mouse = (type, tracks, buttons) => send('Input.dispatchMouseEvent', { type, x: at.x + at.track * tracks, y: at.y, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1 });
    await mouse('mouseMoved', 0, 0); await mouse('mousePressed', 0, 1); await mouse('mouseMoved', 1, 1); await mouse('mouseReleased', 1, 0);
    let failed = '';
    try {
      const settled = async (matches, what, ms) => { let value; await until(async () => matches(value = await draft())
        && await evaluate(`${EDITOR}.readOnly === false && ${EDITOR}.rev === ${JSON.stringify(value.rev)}`), what, ms); return value; };
      await settled((d) => d.section.layout.frames.wide.places.h1.area.join() === '1,3,4,13', 'the move', 8000);
      await evaluate(`document.querySelector('bp-agility [data-block-id=h1]').scrollIntoView({ block: 'center' })`);
      await click('bp-agility [data-block-id=h1]');
      await until(() => evaluate(`${EDITOR}.selected.join() === 'h1'`), 'h1 selected');
      await until(() => evaluate(`${field('heading')}.value === ${JSON.stringify(start.section.blocks[0].heading)}`), 'h1 in the panel');
      for (const [name, value] of Object.entries(VALUES)) {
        await until(() => evaluate(`!!${field(name)}?.closest('ui-field')?.checkVisibility()`), `${name} field`);
        await evaluate(`Object.assign(${field(name)}, { value: ${JSON.stringify(String(value))} }).dispatchEvent(new Event('input'))`);
      }
      await evaluate(`document.querySelector('${APPLY}').scrollIntoView({ block: 'nearest' })`);
      await click(APPLY);
      await settled((d) => d.section.blocks[0].heading === VALUES.heading && d.section.blocks[0].level === 2, 'h1 saved', 6000);
    } catch (error) { failed = String(error.message).slice(0, 200); }
    const log = await evaluate('window.frames_');
    if (failed) bad++;
    t.diagnostic(`round ${round}${round % 2 ? '' : ' (slow)'}: ${failed || 'saved'}`);
    if (failed || round <= 2) for (const line of log) t.diagnostic(`  ${line}`);
    else for (const line of log.filter((l) => l.includes(' -- click') || l.includes('scrollIntoView Apply'))) t.diagnostic(`  ${line}`);
  }
  t.diagnostic(`${bad} of 24 failed`);
});
