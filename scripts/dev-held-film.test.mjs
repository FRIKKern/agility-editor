// In Chrome with a mouse: a film, as pictures, of a block that is carried and let go. Only with AGILITY_EVIDENCE_DIR.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openPage, OPTIONS } from '../test-support/held-page.mjs';

for (const theme of ['light', 'dark']) test(`the film, ${theme}`, {
  ...OPTIONS, skip: OPTIONS.skip || !process.env.AGILITY_EVIDENCE_DIR,
}, async (t) => {
  const { evaluate, mouse, spot, send } = await openPage(t, 14, 1440, theme);
  const dir = process.env.AGILITY_EVIDENCE_DIR ?? '';
  await mkdir(dir, { recursive: true });
  // The pointer isn't in Chrome's own pictures: a dot shows it.
  await evaluate(`(() => { const dot = document.body.appendChild(document.createElement('div'));
    dot.style.cssText = 'position:fixed;z-index:2147483647;width:12px;height:12px;margin:-6px;border-radius:6px;'
      + 'background:currentColor;opacity:.6;pointer-events:none';
    addEventListener('pointermove', (ev) => { dot.style.left = ev.clientX + 'px'; dot.style.top = ev.clientY + 'px'; },
      true); return true; })()`);
  let shots = 0;
  const shot = async () => {
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
    await writeFile(join(dir, `film-${theme}-${String(shots++).padStart(3, '0')}.jpg`), Buffer.from(data, 'base64'));
  };
  /** @param {string} id @param {number} down how far it is carried */
  const take = async (id, down) => {
    const from = await spot(id), to = { x: from.x + Math.sin(3) * 60, y: from.y + down };
    await mouse('mouseMoved', from);
    await shot();
    await mouse('mousePressed', from, 1);
    for (let i = 1; i <= 24; i++) {
      const part = i / 24, ease = part * part * (3 - 2 * part);
      await mouse('mouseMoved', { x: from.x + Math.sin(part * 3) * 60, y: from.y + down * ease }, 1);
      await shot();
    }
    await mouse('mouseReleased', to);
    // The landing is stopped, and drawn step by step.
    await evaluate(`new Promise(requestAnimationFrame).then(() => {
      window.fly = document.getAnimations().filter((a) => a.effect.getKeyframes().some((k) => k.transform));
      fly.forEach((a) => a.pause()); return true; })`);
    for (let ms = 0; ms <= 260; ms += 26) {
      await evaluate(`fly.forEach((a) => { a.currentTime = ${ms}; }); true`);
      await shot();
    }
    await evaluate('fly.forEach((a) => a.finish()); true');
  };
  // A little way and home again; past a text; to the picture's near side; past it; and the picture itself.
  await take('b3', 30);
  await take('b3', 170);
  if (theme === 'dark') return;
  await take('b3', 90);
  await take('b3', 420);
  await take('b5', -330);
});
