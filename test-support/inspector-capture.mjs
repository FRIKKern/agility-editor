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

// On Agility's own page a button in the panel has a quiet face (--face in writing-page.css), and BarkUI's hover shows
// under the pointer. The edge keeps its room, unseen.
export async function checkAddItemStyle({ send, evaluate }, button, size, until) {
  const hoverAt = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  const selector = FIND(button);
  await size(375, 1000);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await evaluate(`(async () => {
    ${selector}.scrollIntoView({ block: 'center' });
    await ${PAINT};
  })()`);
  // Under 1660 px the inspector is a sheet with its Apply row pinned to the sheet's bottom edge. Centred in the sheet,
  // Add item can sit under that row, and the pointer then rests on one of the row's buttons, not on Add item.
  // So aim where Add item is the hit target: anything pinned over its centre is scrolled out of the way first, by
  // the box that pins it, as an author would scroll the sheet to reach the button.
  const aim = () => evaluate(`(async () => {
    const button = ${selector};
    const style = (el) => getComputedStyle(el);
    const pinned = (el) => {
      for (; el && el !== document.body; el = el.parentElement) {
        if (['sticky', 'fixed'].includes(style(el).position)) return el;
      }
      return null;
    };
    const scroller = (el) => {
      for (el = el.parentElement; el && el !== document.body; el = el.parentElement) {
        if (/auto|scroll/.test(style(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
      }
      return document.scrollingElement;
    };
    const name = (hit) => {
      if (!hit) return 'nothing';
      const label = hit.closest('[aria-label]')?.getAttribute('aria-label');
      const slot = hit.dataset.slot ? '[data-slot=' + hit.dataset.slot + ']' : '';
      return hit.localName + slot + (label ? ' in ' + label : '');
    };
    let covered = '';
    for (let tries = 0; tries < 5; tries++) {
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && button.contains(hit)) return [x, y, ''];
      covered = name(hit);
      const cover = pinned(hit), box = cover && scroller(cover);
      if (!cover || cover.contains(button) || !box.contains(button)) button.scrollIntoView({ block: 'center' });
      else {
        const edge = cover.getBoundingClientRect();
        box.scrollBy({ top: edge.top > rect.top ? rect.bottom - edge.top + 8 : rect.top - edge.bottom - 8,
          behavior: 'instant' });
      }
      await ${PAINT};
    }
    return [0, 0, covered];
  })()`);
  const read = () => evaluate(`(() => {
    const button = ${selector};
    if (button.getAnimations().length) return null;
    const style = getComputedStyle(button);
    const probe = document.createElement('span');
    probe.style.color = 'var(--ui-muted-hover)';
    button.append(probe);
    const hover = getComputedStyle(probe).color;
    probe.style.color = 'var(--ui-muted)';
    const face = getComputedStyle(probe).color;
    probe.remove();
    return [button.matches(':hover'), style.backgroundColor, style.borderTopColor, style.borderTopWidth, hover, face];
  })()`);
  try {
    await hoverAt(0, 0);
    const [, idle, border, width, hover, face] = await until(read, (state) => state?.[0] === false);
    const unseen = 'rgba(0, 0, 0, 0)';
    deepEqual([idle, border, width], [face, unseen, '1px']);
    notEqual(idle, unseen);
    notEqual(hover, idle);
    const enter = async () => {
      const [x, y, covered] = await aim();
      await hoverAt(x, y);
      return { covered, state: await read() };
    };
    await until(enter, ({ covered, state }) => !covered && state?.[0] === true && state[1] === hover,
      'Add item uses the hover token');
    await hoverAt(0, 0);
    await until(read, (state) => state?.[0] === false && state[1] === idle, 'Add item has its quiet face again');
  } finally {
    await size(1280);
  }
}
