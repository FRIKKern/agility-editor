// In Chrome with a mouse: a film, as pictures, of blocks that are carried and let go: a text by its handle, up, down,
// to the side and home, and a tall picture by its middle past a text, both ways. Each must do what the film is to show.
// Only with AGILITY_EVIDENCE_DIR. AGILITY_FILM_PHOTO is a JPEG to use for the picture; without it a lake is drawn.
import { equal, ok } from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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

// Each says something else, so it is seen which one moved. The picture is the sixth.
const TEXTS = ['',
  'The first boats go out at eight, when the fog still lies on the water. Bring a warm coat. The wind is colder out '
    + 'there than it looks from the bank, also in July.',
  'The landing is ten minutes from the station. Follow the path down to the water and look for the red boats by the '
    + 'old bridge. In spring the path is wet, and then it is better to take the road round the hill, past the school.',
  'Come back before the bridge closes at dusk, or call us and we will come and fetch you.',
  'On Sundays the kiosk sells coffee and waffles until four, and the dogs are always welcome. There is a tap behind it '
    + 'with good water, and a bench that has the last of the sun.', '',
  'Swallows nest under the roof of the boathouse, so we leave the door open from May.',
  'The oars hang on the north wall. The long ones are for the grey boat, and the short ones for the two small ones.',
  'Nobody knows how deep the lake is.'];

for (const theme of ['light', 'dark']) test(`the film, ${theme}`, {
  ...OPTIONS, skip: OPTIONS.skip || !process.env.AGILITY_EVIDENCE_DIR,
}, async (t) => {
  const { evaluate, mouse, paint, order, send } = await openPage(t, 14, 1440, theme, TEXTS);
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
  const photo = process.env.AGILITY_FILM_PHOTO;
  const scene = photo ? `data:image/jpeg;base64,${(await readFile(photo)).toString('base64')}`
    : `data:image/svg+xml,${encodeURIComponent(lake(1600, 900)).replaceAll("'", '%27')}`;
  ok(await evaluate(`new Promise((done) => { const img = new Image(); img.onload = () => done(true);
    img.onerror = () => done(false); img.src = ${JSON.stringify(scene)}; })`), 'the picture can be shown');
  await evaluate(`(() => { const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(`[data-block-id] img { content: url("${scene}") }`)});
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; return true; })()`);
  /** The middle of a picture, or the handle beside a text, once the mouse is over it.
   * @param {string} id @param {boolean} corner the handle at its corner instead */
  const hold = async (id, corner) => {
    const box = (/** @type {string} */ what) => evaluate(`(() => {
      const r = ${what}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    // In the middle, and then as far as makes the page begin with a whole block under the bar.
    await evaluate(`import('/src/canvas/in-sight.js').then(({ inSight }) => { const own = ${node(id)};
      own.scrollIntoView({ block: 'center', behavior: 'instant' });
      const { top } = inSight(own.parentElement, innerWidth / 2);
      const by = [...own.parentElement.children].map((el) => el.getBoundingClientRect().top - top - 6)
        .sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      scrollBy({ top: by, behavior: 'instant' }); return true; })`);
    await paint();
    const middle = await box(`${node(id)}.firstElementChild`);
    await mouse('mouseMoved', { ...middle, x: middle.x + 1 });
    await mouse('mouseMoved', middle);
    await paint();
    if (corner) {
      await mouse('mousePressed', middle, 1);
      await mouse('mouseReleased', middle);
      await paint();
      return box(`${node(id)}.querySelector('[data-resize=se]')`);
    }
    return id === 'b5' ? middle : box(`${node(id)}.querySelector('[data-grip]')`);
  };
  /** @param {string} id @param {number} across @param {number} down how far it is carried
   * @param {'moved' | 'aside' | 'home' | 'sized'} what it must do, `sized` by its corner
   * @param {number} steps fewer is faster */
  const take = async (id, across, down, what, steps = 20) => {
    const places = `JSON.stringify(document.querySelector('bp-agility').section.layout.frames.wide.places)`;
    const from = await hold(id, what === 'sized'), was = [await order(), await evaluate(places)];
    // A hand sways on its way.
    const sway = what === 'sized' ? 0 : 40;
    const at = (/** @type {number} */ part) => ({ x: from.x + across * part + Math.sin(part * Math.PI) * sway,
      y: from.y + down * part });
    ok(at(1).y > 0 && at(1).y < 900, `let go inside the window: ${at(1).y}`);
    await mouse('mouseMoved', from);
    await shot();
    await mouse('mousePressed', from, 1);
    for (let i = 1; i <= steps; i++) {
      const part = i / steps;
      await mouse('mouseMoved', at(part * part * (3 - 2 * part)), 1);
      await paint();
      await shot();
    }
    await mouse('mouseReleased', at(1));
    // All that moves or fades by the clock is stopped, and drawn step by step.
    await evaluate(`new Promise(requestAnimationFrame).then(() => {
      window.fly = document.getAnimations().filter((a) => a.timeline === document.timeline);
      fly.forEach((a) => a.pause()); return true; })`);
    for (let ms = 0; ms <= 380; ms += 38) {
      await evaluate(`fly.forEach((a) => { a.currentTime = ${ms}; }); true`);
      await shot();
    }
    await evaluate('fly.forEach((a) => { try { a.finish(); } catch { a.play(); } }); true');
    const now = [await order(), await evaluate(places)];
    const did = now[0] !== was[0] ? 'moved' : now[1] === was[1] ? 'home' : sway ? 'aside' : 'sized';
    equal(did, what, `${id} ${across} ${down}`);
  };
  // Smaller and larger by its corner. Then in light the picture first. In dark the text is moved before the picture
  // stands below it, for past a picture the way is long.
  await take('b5', -300, -170, 'sized');
  await take('b5', 220, 124, 'sized');
  if (theme === 'dark') await take('b3', 0, 90, 'moved');
  await take('b5', 0, -130, 'moved');
  if (theme === 'light') {
    await take('b5', 0, 100, 'moved', 10);
    await take('b3', 0, 90, 'moved');
    await take('b3', 0, -230, 'moved');
    await take('b3', 0, 25, 'home');
  }
  // Last: once a block stands aside, the others can't go past each other by the mouse.
  await take('b3', 130, 10, 'aside');
});
