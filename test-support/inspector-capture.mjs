import { deepEqual, notEqual } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const CAPTURES = process.env.AGILITY_INSPECTOR_CAPTURES;
const FIND = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';

export function inspectorCapture({ send, evaluate }, panel, size, until) {
  const selector = FIND(panel);
  return async (kind) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
    for (const width of [375, 1280]) {
      await size(width, 1000);
      for (const scheme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        await until(() => evaluate(`matchMedia('(prefers-color-scheme: ${scheme})').matches`),
          Boolean, 'Theme applied');
        const clip = await evaluate(`(async () => {
          const panel = ${selector};
          panel.scrollIntoView({ block: 'center' });
          await ${PAINT};
          const rect = panel.getBoundingClientRect();
          return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height, scale: 1 };
        })()`);
        const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
        await writeFile(join(CAPTURES, `${kind}-${width}-${scheme}.png`), Buffer.from(shot.data, 'base64'));
      }
    }
    await size(1280);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  };
}

// Compare the channels to BarkUI's own tokens while the pointer enters and leaves the button.
export async function checkAddItemStyle({ send, evaluate }, button, size, until) {
  const hoverAt = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  const selector = FIND(button);
  await size(375, 1000);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await evaluate(`(async () => {
    ${selector}.scrollIntoView({ block: 'center' });
    await ${PAINT};
  })()`);
  // Aim at the button where it is now, not where it was: the narrow layout can still move it after the scroll.
  // The point counts only when the button itself is the hit target there, so the pointer really is over it.
  const aim = () => evaluate(`(async () => {
    const button = ${selector};
    let rect = button.getBoundingClientRect();
    if (rect.top < 0 || rect.left < 0 || rect.bottom > innerHeight || rect.right > innerWidth) {
      button.scrollIntoView({ block: 'center' });
      await ${PAINT};
      rect = button.getBoundingClientRect();
    }
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    const covered = button.contains(hit) ? ''
      : hit ? hit.localName + (hit.dataset.slot ? '[data-slot=' + hit.dataset.slot + ']' : '') : 'nothing';
    return [x, y, covered];
  })()`);
  const read = () => evaluate(`(() => {
    const button = ${selector};
    if (button.getAnimations().length) return null;
    const style = getComputedStyle(button);
    const tokens = ['--ui-background', '--ui-muted-hover', '--ui-input'].map((key) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(' + key + ')';
      button.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });
    return [button.matches(':hover'), style.backgroundColor, style.borderTopColor, style.borderTopWidth, tokens];
  })()`);
  try {
    await hoverAt(0, 0);
    const [, idle, border, width, [background, hover, edge]] = await until(read, (state) => state?.[0] === false);
    deepEqual([idle, border, width], [background, edge, '1px']);
    notEqual(hover, idle);
    const enter = async () => {
      const [x, y, covered] = await aim();
      await hoverAt(x, y);
      return { covered, state: await read() };
    };
    await until(enter, ({ covered, state }) => !covered && state?.[0] === true && state[1] === hover,
      'Add item uses the hover token');
    await hoverAt(0, 0);
    await until(read, (state) => state?.[0] === false && state[1] === idle, 'Add item returns to its outline');
  } finally {
    await size(1280);
  }
}
