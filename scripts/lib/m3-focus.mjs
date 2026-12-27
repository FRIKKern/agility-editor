// Check the ring at the focused element's actual screen position. The screenshot must contain the
// contrasting stripes where the focus style puts them, even under a sticky panel or a clipping ancestor.
import { ok } from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { contrastRatio } from '../../judge/lib/colour.mjs';
import { pngPixels } from '../../test-support/png-pixels.mjs';
import { law } from './m3-accessibility.mjs';

const rgb = (value) => /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)?.slice(1).map(Number);
const hex = (pixel) => '#' + pixel.map((n) => n.toString(16).padStart(2, '0')).join('');

// Coordinates are relative to the border box, positive towards the centre. The two BarkUI shadows
// are ordered edge then gap when inset, gap then edge otherwise. A native outline uses the outer ground.
export function stripes({ shadow, border, width, offset, outline, selected = false }) {
  if (selected) {
    // What is chosen has a 1 px border. Focus has an outline of its own right outside it, so 2 px in all.
    ok(width > 0 && rgb(outline) && offset === 0 && border + width >= 2, 'no separate block focus outline');
    return [[-width / 2, rgb(outline)], [-width - 1.5, null]];
  }
  // The mail region draws a page-coloured outline over its light sandbox shadow.
  if (width > 0 && rgb(outline) && offset === 2) {
    return [[-offset - width / 2, rgb(outline)], [-offset - width - 1.5, null]];
  }
  const layers = shadow.split(/, (?=rgba?\()/).slice(0, 2).map((layer) => {
    const lengths = layer.match(/-?[.\d]+px/g)?.map(parseFloat);
    return { ink: rgb(layer.match(/^rgb\([^)]+\)/)?.[0]), spread: lengths?.[3], inset: layer.includes('inset') };
  });
  if (layers.length === 2) {
    const [a, b] = layers;
    ok(a.ink && b.ink && a.spread > 0 && b.spread > a.spread && a.inset === b.inset, 'no visible shadow bands');
    const pos = (d) => a.inset ? border + d : -d;
    return [[pos(a.spread / 2), a.ink], [pos((a.spread + b.spread) / 2), b.ink]];
  }
  ok(width > 0 && rgb(outline), 'no visible outline');
  return [[-offset - width / 2, rgb(outline)], [offset >= 2 ? -offset / 2 : -offset - width - 1.5, null]];
}

// A DOM edge can land between device pixels. Test neighbouring rows, but require the same pair of
// offsets across a straight five-pixel stretch. A stray text pixel cannot stand in for the ring.
export function pixelContrast(scan, bands) {
  // Anti-aliasing and the inspector fade can mix the two colours. Identify which band a pixel
  // belongs to by proximity, then grade the actual pixels including that loss of contrast.
  const distance = (pixel, ink) => ink.reduce((sum, v, i) => sum + (v - pixel[i]) ** 2, 0);
  const matches = (pixel, ink, other) => pixel && (!ink || (other
    ? distance(pixel, ink) < distance(pixel, other) : distance(pixel, ink) < 3 * 32 ** 2));
  const [[x, a], [y, b]] = bands;
  let best = 0;
  for (const i of [Math.floor(x), Math.ceil(x), Math.floor(x) - 1]) {
    for (const j of [Math.floor(y), Math.ceil(y), Math.floor(y) - 1]) {
      if (i === j) continue;
      const pairs = scan.map((line) => [line[8 + i], line[8 + j]]);
      if (!pairs.every(([first, second]) => matches(first, a, b) && matches(second, b, a))) continue;
      best = Math.max(best, Math.min(...pairs.map(([first, second]) => contrastRatio(hex(first), hex(second)))));
    }
  }
  return best;
}

// Where the ring is, and what it is drawn with.
const place = (tab) => tab.evaluate(`(() => {
  const el = document.activeElement, r = el.getBoundingClientRect(), s = getComputedStyle(el);
  if (!el.matches(':focus-visible') || !r.width || !r.height) throw new Error('No keyboard focus');
  // A width handle stands on the line round its block, which meets its ring above and below: look at its side.
  // The ring round its 9 px has round corners, so only the middle three pixels of the side are straight.
  const side = el.matches('[data-resize=e]');
  const x = Math.round(side ? r.left : (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2);
  const bottom = !side && r.top < 8;
  const y = Math.round(side ? Math.round(r.top) + Math.floor(r.height / 2) : bottom ? r.bottom : r.top);
  return { x, y, side, bottom, selected: el.hasAttribute('data-block-id'), left: scrollX, top: scrollY,
    height: innerHeight, shadow: s.boxShadow,
    border: parseFloat(bottom ? s.borderBottomWidth : s.borderTopWidth), outline: s.outlineColor,
    width: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset) };
})()`);

// A control can move after its place is read: the Email region, for one, lets go of its fit up to 250 ms after focus
// has left it. A picture can also be older than the place. So a picture counts only when the ring stood in the same
// place before and after it, and the same place and picture came again two frames later.
// A ring that is missing, or hidden where the control comes to rest, still fails.
const TRIES = 40;

export async function ring(tab, id) {
  const places = [];
  let last;
  for (let i = 0; i < TRIES; i++) {
    const style = await place(tab), scan = await picture(tab, style);
    const held = isDeepStrictEqual(await place(tab), style);
    if (held && last && isDeepStrictEqual(last, { style, scan })) {
      ok(scan, id + ' ring off screen at ' + style.y);
      if (places.length > 1) console.log(id + ' ring held still after ' + JSON.stringify(places));
      return grade(id, style, scan, places);
    }
    last = held ? { style, scan } : undefined;
    places.push([style.x, style.y, style.left, style.top]);
    await settle(tab.evaluate);
  }
  throw Error(id + ' never held still for its picture ' + JSON.stringify(places.slice(-4)));
}

/** The pixels across the ring, from outside the control and in, or null when it is out of the window. */
async function picture(tab, { x, y, side, bottom, left, top, height }) {
  if (!(y >= 8 && y <= height - 8)) return null;
  // Beyond-viewport capture can move the pinned sheet. Stay on screen and pass document coordinates.
  const clip = side ? { x: left + x - 8, y: top + y - 1, width: 16, height: 3, scale: 1 }
    : { x: left + x - 2, y: top + y - 8, width: 5, height: 16, scale: 1 };
  const { data } = await tab.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
  const pixels = pngPixels(Buffer.from(data, 'base64'));
  if (bottom) pixels.reverse();
  return side ? pixels : pixels[0].map((_, i) => pixels.map((line) => line[i]));
}

function grade(id, style, scan, places) {
  let bands;
  try { bands = stripes(style); }
  catch (error) { throw Error(id + ': ' + error.message + ' ' + JSON.stringify(style)); }
  const value = pixelContrast(scan, bands);
  const line = scan[scan.length >> 1];
  ok(value >= law.threshold.nonText, id + ' focus contrast ' + value + ' ' + JSON.stringify({ style, line, places }));
  return value;
}
