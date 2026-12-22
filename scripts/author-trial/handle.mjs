// The width's handle with the keyboard on it, pixel by pixel.
import { test } from 'node:test';
const at = (path) => import(`${process.cwd()}/${path}`);
const { node, openPage, options } = await at('test-support/mark-page.mjs');
const { pngPixels } = await at('test-support/png-pixels.mjs');
for (const [width, id] of [[1280, 'b3'], [390, 'b2']]) test(`handle at ${width}`, options, async (t) => {
  const { evaluate, press, send, paint } = await openPage(t, undefined, width);
  await press(node(id));
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, modifiers: 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F2', code: 'F2', windowsVirtualKeyCode: 113, modifiers: 8 });
  await paint();
  t.diagnostic(await evaluate(`(() => { const el = document.activeElement, s = getComputedStyle(el), r = el.getBoundingClientRect(),
    b = el.parentElement, c = getComputedStyle(b); return JSON.stringify({ el: el.dataset.resize, visible: el.matches(':focus-visible'),
    box: [r.left, r.top, r.width, r.height], outline: s.outline, border: s.border, shadow: s.boxShadow, bg: s.backgroundColor,
    block: [b.getBoundingClientRect().right, c.border, c.outline, c.boxShadow], keys: b.parentElement.dataset.keys,
    lines: [...document.querySelectorAll('[data-slot=agility-chosen]')].map((n) => n.style.cssText) }); })()`));
  const r = await evaluate('(({ left, top }) => ({ x: Math.round(left) - 5 + scrollX, y: Math.round(top) - 8 + scrollY }))(document.activeElement.getBoundingClientRect())');
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false,
    clip: { ...r, width: 20, height: 26, scale: 1 } });
  for (const line of pngPixels(Buffer.from(data, 'base64'))) t.diagnostic('PX ' + line.map((p) => String(p[0]).padStart(3)).join(' '));
});
