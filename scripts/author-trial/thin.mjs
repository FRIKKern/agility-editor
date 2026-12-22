// What happens when a one column wide block is dragged at 390 px, just after its words were closed.
import { test } from 'node:test';
const at = (path) => import(`${process.cwd()}/${path}`);
const { editor, node, openPage, options, text } = await at('test-support/mark-page.mjs');
const LIST = [{ id: 'thin', type: 'paragraph', text: 'We go to sea.', wide: [1, 1, 3, 2], compact: [1, 1, 3, 2] },
  { id: 'rest', type: 'paragraph', text, wide: [3, 1, 4, 25], compact: [3, 1, 4, 9] }];
const SEE = `(() => { const r = (s) => { const el = document.querySelector(s); if (!el) return null;
  const b = el.getBoundingClientRect(); return [b.top, b.bottom].map(Math.round).join('-'); };
  const b = ${node('thin')}.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
  const hit = document.elementFromPoint(x, y);
  return JSON.stringify({ y: Math.round(y), scroll: Math.round(scrollY), thin: r('[data-block-id=thin]'),
    bar: r('[data-slot=agility-bar]'), sheet: r('.inspector'), hit: hit && (hit.id || hit.dataset.slot || hit.localName)
      + ' in ' + (hit.closest('[data-slot^=agility]')?.dataset.slot ?? '-'), act: document.activeElement.localName + '.'
      + (document.activeElement.dataset.slot ?? document.activeElement.dataset.blockId ?? ''),
    ro: ${editor}.readOnly, sel: ${editor}.selected.join(), ghost: !!document.querySelector('[data-slot=agility-ghost]'),
    said: document.querySelector('[data-slot=agility-bar]')?.innerText.replace(/\\s+/g, ' ').slice(-90),
    area: ${editor}.section.layout.frames.compact.places.thin.area.join() }); })()`;
for (const wait of [0, 1200]) test(`thin, ${wait} ms after Escape`, options, async (t) => {
  const { evaluate, mouse, paint, key } = await openPage(t, LIST, 390, (s) => { s.layout.article = false; });
  const see = async (what) => t.diagnostic(`${what}: ${await evaluate(SEE)}`);
  const rest = (ms) => evaluate(`new Promise((done) => setTimeout(() => done(true), ${ms}))`);
  const middle = () => evaluate(`(() => { const r = ${node('thin')}.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width) }; })()`);
  await evaluate(`(() => { window.seen = []; for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'focusin',
    'bp-agility:ops', 'scroll', 'bp-agility:select']) window.addEventListener(type, (e) => seen.push(type + '@'
      + Math.round(performance.now()) + ' ' + (e.target.dataset?.slot ?? e.target.localName ?? '') + ' '
      + Math.round(scrollY)), true); return true; })()`);
  await see('start');
  const { w, ...first } = await middle();
  const press = async (clickCount) => {
    await mouse('mousePressed', { ...first, clickCount }, 1);
    await mouse('mouseReleased', { ...first, clickCount });
    await paint();
  };
  await press(1); await see('chosen');
  await rest(700); await see('chosen, later');
  await press(1); await press(2); await see('writing');
  await key('Escape', 'Escape');
  await see('Escape');
  await rest(wait); await see('before the drag');
  const { x, y } = await middle();
  t.diagnostic(`presses ${x},${y}, ${w} wide`);
  await mouse('mousePressed', { x, y }, 1); await see('pressed');
  for (const dx of [12, 2 * w + 24]) { await mouse('mouseMoved', { x: x + dx, y }, 1); await see(`moved ${dx}`); }
  await mouse('mouseReleased', { x: x + 2 * w + 24, y });
  await see('released');
  for (const ms of [100, 400, 1500]) { await rest(ms); await see(`+${ms}`); }
  for (const line of await evaluate('seen')) t.diagnostic(line);
});
