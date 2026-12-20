// Measure the visible, scaled sandbox in the editor screenshot. Compare the same device pixels with
// only this link's glyph fill or outline removed. This isolates ink from its own ground even on a
// reversed button. Sample solid strokes, not every antialiased fringe. No claim about other mail clients.
import { deepEqual, notEqual, ok, rejects } from 'node:assert/strict';
import { settle } from '../../judge/browser/canvas-walk.mjs';
import { contrastRatio } from '../../judge/lib/colour.mjs';
import { inMailFrame } from '../../test-support/mail-frame.mjs';
import { pngPixels } from '../../test-support/png-pixels.mjs';
import { law } from './m3-accessibility.mjs';

const hex = pixel => '#' + pixel.map(n => n.toString(16).padStart(2, '0')).join('');

// Require five ink pixels, or a continuous five-pixel run for the focus stripe. A static high-contrast
// table border or the editor's outer region ring never changes and therefore contributes only 1:1.
export function linkContrast(kind, shown, ground, label) {
  notEqual(shown, ground, 'same screenshot');
  const height = shown.length, width = shown[0]?.length;
  ok(height >= 5 && width >= 5 && height === ground.length, 'missing link pixels');
  const ratios = shown.map((line, y) => {
    ok(line.length === width && ground[y].length === width, 'mismatched link pixels');
    return line.map((pixel, x) => contrastRatio(hex(pixel), hex(ground[y][x])));
  });
  let value = 0;
  if (kind === 'text') {
    value = ratios.flat().sort((a, b) => b - a)[4];
  } else {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (x + 5 <= width) value = Math.max(value, Math.min(...ratios[y].slice(x, x + 5)));
      if (y + 5 <= height) {
        const column = ratios.slice(y, y + 5).map(line => line[x]);
        value = Math.max(value, Math.min(...column));
      }
    }
  }
  const floor = kind === 'text' ? law.threshold.text : law.threshold.nonText;
  ok(value >= floor, label + ' email ' + kind + ' pixel contrast ' + value + ' below ' + floor);
  return value;
}

// The iframe has no border and scales from its top left. CDP clips in top-level document coordinates.
// Read its current position after Tab has scrolled the preview. Never capture beyond the visible viewport.
async function location(tab, index) {
  const rect = await inMailFrame(tab.port, `(() => {
    const a = document.links[${index}];
    if (a !== document.activeElement || !a.matches(':focus-visible')) return null;
    const { left, top, right, bottom } = a.getBoundingClientRect();
    return { left, top, right, bottom };
  })()`);
  ok(rect, 'lost mail link focus');
  const clip = await tab.evaluate(`(() => {
    const frame = document.querySelector('#mail-preview iframe'), box = frame.getBoundingClientRect();
    if (document.activeElement !== frame) return null;
    const r = ${JSON.stringify(rect)}, scale = box.width / frame.offsetWidth;
    const x = Math.max(0, Math.floor(box.left + r.left * scale) - 5);
    const y = Math.max(0, Math.floor(box.top + r.top * scale) - 5);
    const right = Math.min(innerWidth, Math.ceil(box.left + r.right * scale) + 5);
    const bottom = Math.min(innerHeight, Math.ceil(box.top + r.bottom * scale) + 5);
    return { x: scrollX + x, y: scrollY + y, width: right - x, height: bottom - y, scale: 1 };
  })()`);
  ok(clip?.width >= 5 && clip.height >= 5, 'mail link outside viewport');
  return clip;
}

export async function mailPixels(tab, index, label) {
  await settle(tab.evaluate);
  const clip = await location(tab, index);
  const link = 'document.links[' + index + ']';
  const original = await inMailFrame(tab.port, link + ".getAttribute('style')");
  async function capture(css = '') {
    try {
      if (css) await inMailFrame(tab.port, link + '.style.cssText += ' + JSON.stringify('; ' + css));
      await settle(tab.evaluate);
      deepEqual(await location(tab, index), clip, label + ' moved during mail capture');
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
      return pngPixels(Buffer.from(data, 'base64'));
    } finally {
      if (css) await inMailFrame(tab.port, original === null ? link + ".removeAttribute('style')"
        : link + ".setAttribute('style', " + JSON.stringify(original) + ')');
    }
  }
  const shown = await capture();
  const textGround = await capture('-webkit-text-fill-color: transparent !important');
  const focusGround = await capture('outline: none !important');
  // A shifted or animated background could otherwise pass as ink in both comparisons.
  deepEqual(await capture(), shown, label + ' changed after restoring link paint');
  const text = linkContrast('text', shown, textGround, label);
  const focus = linkContrast('focus', shown, focusGround, label);
  // Plant faint ink on the first actual link in each view. Keep the unrelated border and words intact.
  if (index === 0) {
    const faint = 'rgba(127, 127, 127, 0.1) !important';
    await rejects(async () => linkContrast('text', await capture('-webkit-text-fill-color: ' + faint),
      textGround, label), /email text pixel contrast/);
    await rejects(async () => linkContrast('focus', await capture('outline: 1px solid ' + faint),
      focusGround, label), /email focus pixel contrast/);
  }
  return { label, text, focus };
}
