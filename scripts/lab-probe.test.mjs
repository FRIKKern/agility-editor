// LAB, never merge. What an author meets with one click, in four places that looked like faults of the page.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { editor, node, openPage, OPTIONS } from '../test-support/one-click-page.mjs';
import { VIEW } from '../test-support/view-tools.mjs';
import { openPhotoTab } from '../test-support/photo-tab.mjs';
import { drawPhotos } from '../test-support/photo-files.mjs';

const say = (/** @type {string} */ what, /** @type {any} */ seen) => console.log(`PROBE ${what} ${JSON.stringify(seen)}`);
const q = (/** @type {string} */ s) => `document.querySelector(${JSON.stringify(s)})`;
const VIEW_SEEN = `(() => { const at = ${q(VIEW)}, r = at.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  let light = 1; for (let n = at; n; n = n.parentElement) light *= Number(getComputedStyle(n).opacity);
  return { there: at.checkVisibility(), x, y, light, hit: r.width > 0 && at.contains(document.elementFromPoint(x, y)),
    open: at.getAttribute('aria-expanded'), text: !!document.querySelector('[data-slot=agility-text]') }; })()`;

for (const [width, font] of [[390, 16], [390, 32], [700, 32], [1440, 16], [1440, 32]]) for (const typed of ['', 'X']) {
  test(`View at ${width}, ${font} px, ${typed ? 'with a new letter' : 'nothing written'}`, OPTIONS, async (t) => {
    const { click, aim, evaluate, mouse, paint, send } = await openPage(t, width, { font });
    const press = async (/** @type {any} */ at) => { await mouse('mouseMoved', { x: at.x - 9, y: at.y + 9 });
      await mouse('mouseMoved', at); await pause(400); const now = await evaluate(VIEW_SEEN);
      await mouse('mousePressed', at, 1); await pause(60); await mouse('mouseReleased', at); await pause(500); return now; };
    await evaluate('scrollTo(0, 0); true');
    await click((await aim('last', 0.5)).at, typed);
    await pause(300);
    const first = await evaluate(VIEW_SEEN);
    let now = first, how = 'straight on View';
    if (!first.there) {
      how = 'beside the text first, then View';
      const beside = await evaluate(`(() => { const r = ${node('last')}.getBoundingClientRect(); return { x: 4, y: r.bottom + 12 }; })()`);
      await press(beside);
      now = await evaluate(VIEW_SEEN);
    }
    const hovering = await press({ x: now.x, y: now.y });
    say(`view ${width} ${font} "${typed}"`, { how, first, hovering, after: await evaluate(VIEW_SEEN) });
    void send; await paint();
  });
}

test('what scrolls the page at a press', OPTIONS, async (t) => {
  const { click, evaluate, paint, send, key } = await openPage(t, 1700, { font: 32 });
  await send('Emulation.setDeviceMetricsOverride', { width: 1700, height: 330, deviceScaleFactor: 1, mobile: false });
  await evaluate(`(() => { window.trace = []; const note = (what, args) => trace.push([what, Math.round(scrollY),
      args, new Error().stack.split('\\n').slice(3, 8).map((l) => l.trim().replace(location.origin, '')).join(' < ')]);
    for (const [proto, name] of [[Element.prototype, 'scrollIntoView'], [HTMLElement.prototype, 'focus'],
      [HTMLTextAreaElement.prototype, 'setSelectionRange'], [window, 'scrollBy'], [window, 'scrollTo']]) {
      const was = proto[name]; proto[name] = function (...args) { note(name + ' ' + (this.dataset?.blockId ?? this.dataset?.slot ?? this.localName ?? ''),
        JSON.stringify(args)); const at = scrollY, r = was.apply(this, args);
        if (scrollY !== at) trace.push(['  moved by ' + (scrollY - at)]); return r; }; }
    let last = scrollY; addEventListener('scroll', () => { trace.push(['scroll event', last, scrollY]); last = scrollY; });
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'click', 'focusin']) addEventListener(type, (e) =>
      trace.push([type, Math.round(scrollY), e.target.dataset?.blockId ?? e.target.dataset?.slot ?? e.target.localName]), true);
    return true; })()`);
  const top = () => evaluate(`Math.round(${node('long')}.getBoundingClientRect().top)`);
  for (const [from, dy] of [[-60, 120], [150, 0]]) {
    await evaluate(`scrollBy({ top: ${await top()} - ${from}, behavior: 'instant' }); true`);
    await paint();
    await pause(300);
    const was = await top(), at = await evaluate(`(() => { const range = document.createRange();
      range.selectNodeContents(${node('long')}.firstElementChild);
      const r = range.getClientRects()[0]; return { x: r.left + 60, y: (r.top + r.bottom) / 2 + ${dy} }; })()`);
    const size = await evaluate(`(() => { const r = ${node('long')}.getBoundingClientRect(); return [r.top, r.bottom, innerHeight,
      document.querySelector('[data-slot=agility-bar]').getBoundingClientRect().height, getComputedStyle(document.documentElement).scrollPaddingTop]; })()`);
    await evaluate('trace.length = 0; true');
    await click(at);
    await paint();
    await pause(300);
    say(`scroll from ${from}`, { was, at, size, now: await top() });
    for (const line of await evaluate('trace')) console.log(`PROBE   ${JSON.stringify(line)}`);
    await key('Escape');
    await evaluate(`document.activeElement.blur(); ${editor}.select([]); true`);
  }
});

for (const name of ['Cancel paragraph', 'Apply paragraph']) test(`${name} by mouse`, OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, click } = tab;
  await evaluate(`${editor}.focusBlock('p1'); true`);
  await evaluate(`${q('ui-button[aria-label="Edit paragraph"] [data-slot=button]')}.scrollIntoView({ block: 'center' }); true`);
  await click('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
  await pause(300);
  await tab.send('Input.insertText', { text: ' More' });
  await evaluate(`${q(`ui-button[aria-label="${name}"] [data-slot=button]`)}.scrollIntoView({ block: 'center' }); true`);
  await click(`ui-button[aria-label="${name}"] [data-slot=button]`);
  await pause(500);
  say(name, await evaluate(`({ form: !!${q('[aria-label="Edit paragraph"][role=group]')},
    textOpen: !!${q('[data-slot=agility-text]')}, focus: document.activeElement.localName + ' ' + (document.activeElement.dataset.slot ?? ''),
    words: ${editor}.section.blocks.find(({ id }) => id === 'p1').text ?? '' })`));
});

test('a picture is read while the author writes elsewhere', OPTIONS, async (t) => {
  const tab = await openPhotoTab(t), { evaluate, click, saved, select, choose, key } = tab;
  const [photo] = await drawPhotos(tab.port, [{ type: 'image/jpeg', quality: 0.9, width: 600, height: 400, seed: 80 }]);
  const words = () => evaluate(`[...document.querySelectorAll('[role=status], [role=alert]')].filter((n) => n.textContent.trim())
    .map((n) => [n.checkVisibility({ visibilityProperty: true }), n.textContent.trim().slice(0, 120)])`);
  await select('img');
  await choose('a.jpg', photo);
  await evaluate(`${q('[data-block-id=p1]')}.scrollIntoView({ block: 'center' }); true`);
  await click('[data-block-id=p1] p');
  await tab.send('Input.insertText', { text: ' More' });
  await pause(3000);
  const during = { landed: (await saved()).src.startsWith('data:'), open: await evaluate(`!!${q('[data-slot=agility-text]')}`), said: await words() };
  await key('Escape');
  await pause(2500);
  say('picture', { during, after: { landed: (await saved()).src.startsWith('data:'), said: await words() } });
});
