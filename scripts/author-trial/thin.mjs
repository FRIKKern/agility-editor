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

const LOG = `(() => { window.seen = []; const name = (n) => n?.dataset?.slot ?? n?.localName ?? 'window';
  const put = (what) => seen.push(Math.round(performance.now() * 10) / 10 + ' ' + what);
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture',
    'lostpointercapture', 'dragstart', 'selectstart', 'focusin', 'focusout', 'bp-agility:ops', 'scroll', 'keydown'])
    window.addEventListener(type, (e) => put(type + ' ' + name(e.target) + ' ' + [e.clientX, e.clientY, e.buttons,
      e.pointerId, e.isPrimary].join()), true);
  const canvas = document.querySelector('[data-slot=agility-canvas]'), { releasePointerCapture } = Element.prototype;
  Element.prototype.releasePointerCapture = function (id) {
    put('RELEASE ' + new Error().stack.split('\\n').slice(2, 7).map((l) => l.trim().replace(/https?:\\/\\/[^/]+/, '')).join(' < '));
    return releasePointerCapture.call(this, id); };
  new MutationObserver((all) => put('canvas ' + all.map((m) => m.type === 'attributes' ? name(m.target) + '@'
    + m.attributeName : '+' + [...m.addedNodes].map(name) + ' -' + [...m.removedNodes].map(name)).join(' | ')
    .slice(0, 200))).observe(canvas, { childList: true, subtree: true, attributes: true });
  return true; })()`;
const HAND = `(() => { const b = ${node('thin')}, c = b.parentElement, r = b.getBoundingClientRect();
  const g = getComputedStyle(c); return JSON.stringify({ arrange: b.hasAttribute('data-arrangeable'),
  cols: g.gridTemplateColumns, rows: g.gridTemplateRows, data: c.dataset.cols, w: r.width, h: r.height,
  handles: [...b.querySelectorAll('[data-resize]')].map((h) => { const q = h.getBoundingClientRect();
    return [h.dataset.resize, h.checkVisibility(), q.left, q.top, q.width, q.height].join(); }) }); })()`;
for (const [name, writes, slow, button] of [1, 2, 3].flatMap((n) => [['none', 60], ['left', 60], ['none', 0],
  ['left', 0]].map(([held, ms]) => [`${n}: wrote, ${ms} ms, button ${held}`, true, ms, held]))) test(name, options, async (t) => {
  const { evaluate, mouse, paint, key, send } = await openPage(t, LIST, 390, (s) => { s.layout.article = false; });
  const rest = (ms) => evaluate(`new Promise((done) => setTimeout(() => done(true), ${ms}))`);
  const middle = () => evaluate(`(() => { const r = ${node('thin')}.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width) }; })()`);
  const { w, ...first } = await middle();
  const press = async (clickCount) => {
    await mouse('mousePressed', { ...first, clickCount }, 1);
    await mouse('mouseReleased', { ...first, clickCount });
    await paint();
  };
  await press(1); await rest(700);
  if (writes) { await press(1); await press(2); await key('Escape', 'Escape'); await rest(300); }
  const { x, y } = await middle();
  t.diagnostic(`presses ${x},${y} ${await evaluate(HAND)}`);
  await evaluate(LOG);
  await mouse('mousePressed', { x, y }, 1);
  if (slow) await rest(slow);
  const ghosts = [];
  for (const dx of [12, 2 * w + 24]) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y, buttons: 1, button });
    if (slow) { await rest(slow); ghosts.push(await evaluate("document.querySelectorAll('[data-slot=agility-ghost]').length")); }
  }
  await mouse('mouseReleased', { x: x + 2 * w + 24, y });
  await rest(1500);
  t.diagnostic(`MOVED ${await evaluate(`${editor}.section.layout.frames.compact.places.thin.area.join()`) !== '1,1,3,2'}`);
  t.diagnostic(`ghosts ${ghosts}; ${await evaluate(SEE)}`);
  for (const line of await evaluate('seen')) t.diagnostic(line.slice(0, 600));
});
