// In Chrome with a mouse: a film, as pictures, of blocks that are carried and let go: a paragraph by its handle, and a
// picture by its middle, slowly and fast. Only with AGILITY_EVIDENCE_DIR.
import { ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { node, openPage, OPTIONS } from '../test-support/held-page.mjs';

// A lake in the evening, drawn: what is under a carried picture must be seen as in a photo.
const lake = (/** @type {number} */ w, /** @type {number} */ h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}"
  height="${h}" viewBox="0 0 90 60" preserveAspectRatio="none"><defs><linearGradient id="s" x2="0" y2="1">
  <stop stop-color="steelblue"/><stop offset="1" stop-color="peachpuff"/></linearGradient>
  <linearGradient id="w" x2="0" y2="1"><stop stop-color="lightsalmon"/><stop offset="1" stop-color="midnightblue"/>
  </linearGradient></defs><path fill="url(#s)" d="M0 0h90v34H0z"/><circle cx="62" cy="25" r="4" fill="lemonchiffon"/>
  <path fill="slategray" d="M0 34V22l14-9 12 11 13-7 17 12 14-6 20 8v3z"/><path fill="url(#w)" d="M0 34h90v26H0z"/>
  <path fill="darkslategray" d="M0 34v-6l5-5 4 6 6-4 7 9zM0 60v-9l24 3 12 6z"/></svg>`;

for (const theme of ['light', 'dark']) test(`the film, ${theme}`, {
  ...OPTIONS, skip: OPTIONS.skip || !process.env.AGILITY_EVIDENCE_DIR,
}, async (t) => {
  const { evaluate, mouse, paint, send } = await openPage(t, 14, 1440, theme);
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
  const image = `${node('b5')}.querySelector('img')`;
  const { w, h } = await evaluate(`({ w: ${image}.naturalWidth, h: ${image}.naturalHeight })`);
  const scene = `data:image/svg+xml,${encodeURIComponent(lake(w, h)).replaceAll("'", '%27')}`;
  ok(await evaluate(`new Promise((done) => { const img = new Image(); img.onload = () => done(true);
    img.onerror = () => done(false); img.src = ${JSON.stringify(scene)}; })`), 'the drawn lake can be shown');
  await evaluate(`(() => { const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(`[data-block-id] img { content: url("${scene}") }`)});
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; return true; })()`);
  /** The middle of a picture, or the handle beside a text, once the mouse is over it. @param {string} id */
  const hold = async (id) => {
    const picture = id === 'b5', box = (/** @type {string} */ what) => evaluate(`(() => {
      const r = ${what}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await evaluate(picture ? `${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' }); true`
      : 'scrollTo({ top: 0, behavior: "instant" }); true');
    await paint();
    const middle = await box(`${node(id)}.firstElementChild`);
    await mouse('mouseMoved', { ...middle, x: middle.x + 1 });
    await mouse('mouseMoved', middle);
    await paint();
    return picture ? middle : box(`${node(id)}.querySelector('[data-grip]')`);
  };
  /** @param {string} id @param {number} down how far it is carried @param {number} steps fewer is faster */
  const take = async (id, down, steps = 24) => {
    const from = await hold(id), to = { x: from.x + Math.sin(3) * 60, y: from.y + down };
    await mouse('mouseMoved', from);
    await shot();
    await mouse('mousePressed', from, 1);
    for (let i = 1; i <= steps; i++) {
      const part = i / steps, ease = part * part * (3 - 2 * part);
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
  if (theme === 'dark') {
    await take('b3', 170);
    await take('b5', -330);
    return;
  }
  // The text a little way and home again, and past the picture; the picture slowly up, and fast down.
  await take('b3', 30);
  await take('b3', 420);
  await take('b5', -330);
  await take('b5', 330, 8);
});
