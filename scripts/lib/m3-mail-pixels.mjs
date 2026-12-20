// Measure the visible, scaled sandbox in the editor screenshot. Compare the same device pixels with
// only this link's glyph fill or outline removed. This isolates ink from its own ground even on a
// reversed button. Sample solid strokes, not every antialiased fringe. No claim about other mail clients.
import { deepEqual, notEqual, ok, rejects } from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { until } from '../../test-support/dev-editor-tab.mjs';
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

// Arrow scrolling, Tab and the delayed mail-region fit can all move the frame. Wait for
// contiguous stable geometry beyond the 250 ms fit delay, including fractional pixel positions.
// This runs before any screenshot or scoring. A later move still fails the capture.
export function stableGeometry() {
  let previous, since, count = 0;
  return (sample, now) => {
    if (!sample || !isDeepStrictEqual(previous, sample)) {
      previous = sample;
      since = now;
      count = 0;
    }
    return !!sample && ++count >= 4 && now - since >= 300;
  };
}

// Read only. Tab and the editor must reveal the link themselves. The borderless iframe
// scales from its top left. Intersect its inner viewport with the editor and every clipping pane.
async function location(tab, index, readFrame) {
  const rect = await readFrame(tab.port, `(() => {
    const a = document.links[${index}];
    if (!a || a !== document.activeElement || !a.matches(':focus-visible')) return null;
    const { left, top, right, bottom } = a.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    return { left, top, right, bottom, clientWidth, clientHeight };
  })()`);
  ok(rect, 'lost mail link focus');
  const geometry = await tab.evaluate(`(() => {
    const frame = document.querySelector('#mail-preview iframe'), box = frame.getBoundingClientRect();
    if (document.activeElement !== frame) return null;
    const region = frame.closest('[data-slot=agility-mail-content]');
    const r = ${JSON.stringify(rect)}, scale = box.width / frame.offsetWidth;
    const left = box.left + r.left * scale, top = box.top + r.top * scale;
    const right = box.left + r.right * scale, bottom = box.top + r.bottom * scale;
    const { clientWidth, clientHeight } = document.documentElement;
    const visible = {
      left: Math.max(0, box.left), top: Math.max(0, box.top),
      right: Math.min(clientWidth, box.right, box.left + r.clientWidth * scale),
      bottom: Math.min(clientHeight, box.bottom, box.top + r.clientHeight * scale),
    };
    for (let el = frame.parentElement; el; el = el.parentElement) {
      const s = getComputedStyle(el), bounds = el.getBoundingClientRect();
      if (el === region || s.overflowX !== 'visible') {
        const x = bounds.left + el.clientLeft;
        visible.left = Math.max(visible.left, x);
        visible.right = Math.min(visible.right, x + el.clientWidth);
      }
      if (el === region || s.overflowY !== 'visible') {
        const y = bounds.top + el.clientTop;
        visible.top = Math.max(visible.top, y);
        visible.bottom = Math.min(visible.bottom, y + el.clientHeight);
      }
    }
    return { left, top, right, bottom, visible, scrollX, scrollY,
      viewport: [clientWidth, clientHeight], dark: matchMedia('(prefers-color-scheme: dark)').matches,
      frameScale: scale, deviceScale: devicePixelRatio };
  })()`);
  ok(geometry, 'lost mail frame focus');
  return geometry;
}

// Filled links have inset rings. Plain links need the offset and stroke outside their bounds.
// The extra screenshot margin is sampling space, not a minimum clearance for the link.
export function mailClip(geometry, outline, label) {
  const { left, top, right, bottom, visible, viewport, frameScale, deviceScale, scrollX, scrollY } = geometry;
  const extra = Math.max(0, outline.width + outline.offset) * frameScale;
  ok(deviceScale === 1 && frameScale > 0 && outline.width > 0 && right > left && bottom > top &&
    left - extra >= visible.left && top - extra >= visible.top &&
    right + extra <= visible.right && bottom + extra <= visible.bottom,
    label + ' clipped mail link or focus ring ' + JSON.stringify({ geometry, outline }));
  const margin = Math.max(5, Math.ceil(extra));
  const x = Math.max(0, Math.floor(left) - margin), y = Math.max(0, Math.floor(top) - margin);
  const width = Math.min(viewport[0], Math.ceil(right) + margin) - x;
  const height = Math.min(viewport[1], Math.ceil(bottom) + margin) - y;
  return { x: scrollX + x, y: scrollY + y, width, height, scale: 1 };
}

// Straight centre cuts through all four edges, outside to inside. Include the same coordinates
// with the outline suppressed, so the underlying table border and any blending are visible in CI.
export function edgeSamples(pixels) {
  const h = pixels.length, w = pixels[0]?.length;
  ok(h >= 20 && w >= 20, 'missing mail edge pixels');
  const horizontal = pixels[Math.floor(h / 2)], vertical = pixels.map(line => line[Math.floor(w / 2)]);
  const start = line => line.slice(0, 10).map(hex);
  return { top: start(vertical), right: start(horizontal.toReversed()),
    bottom: start(vertical.toReversed()), left: start(horizontal) };
}

export async function mailPixels(tab, index, label, readFrame = inMailFrame) {
  const link = 'document.links[' + index + ']';
  await settle(tab.evaluate);
  const stable = stableGeometry();
  let geometry = await location(tab, index, readFrame);
  stable(geometry, performance.now());
  await until(async () => {
    await settle(tab.evaluate);
    geometry = await location(tab, index, readFrame);
    return stable(geometry, performance.now());
  }, label + ' stable mail link geometry', 5000);
  // Score the first settled position once, before changing anything for pixel isolation.
  const outline = await readFrame(tab.port, `(() => {
    const s = getComputedStyle(${link});
    return { css: s.outline, width: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset) };
  })()`);
  const clip = mailClip(geometry, outline, label);
  const original = await readFrame(tab.port, link + ".getAttribute('style')");
  async function capture(css = '') {
    try {
      if (css) await readFrame(tab.port, link + '.style.cssText += ' + JSON.stringify('; ' + css));
      await settle(tab.evaluate);
      deepEqual(await location(tab, index, readFrame), geometry, label + ' moved during mail capture');
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false });
      deepEqual(await location(tab, index, readFrame), geometry, label + ' moved during screenshot');
      const pixels = pngPixels(Buffer.from(data, 'base64'));
      deepEqual([pixels[0]?.length, pixels.length], [clip.width, clip.height], label + ' capture dimensions');
      return pixels;
    } finally {
      if (css) await readFrame(tab.port, original === null ? link + ".removeAttribute('style')"
        : link + ".setAttribute('style', " + JSON.stringify(original) + ')');
    }
  }
  const shown = await capture();
  const textGround = await capture('-webkit-text-fill-color: transparent !important');
  const focusGround = await capture('outline: none !important');
  console.log('A11Y-1 mail edges ' + JSON.stringify({ label, geometry, clip, outline,
    focused: edgeSamples(shown), outlineOff: edgeSamples(focusGround) }));
  // A shifted or animated background could otherwise pass as ink in both comparisons.
  ok(isDeepStrictEqual(await capture(), shown), label + ' changed after restoring link paint');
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
