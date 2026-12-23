import { pngPixels } from './png-pixels.mjs';

export const afterPaint = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';
/** What a shade differs by at least, out of 255. A gradient in the ground's own colour can be 1 off it, which nobody
 * sees. */
const SEEN = 8;
/** Whether a shade shows at one edge of the frame: a 6px strip there, captured with and without the background.
 * The preview scrolls inside its own box, so the strip is the part of the frame the preview shows. */
export async function frameShaded({ evaluate, send }, side) {
  const clip = await evaluate(`(() => {
    const pre = document.querySelector('#tui-preview pre');
    pre.scrollIntoView({ block: 'nearest' });
    const box = pre.getBoundingClientRect(), shown = pre.closest('#tui-preview').getBoundingClientRect();
    const top = Math.max(box.top, shown.top), bottom = Math.min(box.top + pre.clientHeight, shown.bottom);
    const x = ${side === 'left' ? 'box.left' : 'box.left + pre.clientWidth - 6'};
    return { x: x + scrollX, y: top + scrollY, width: 6, height: bottom - top, scale: 1 };
  })()`);
  const shot = async () => {
    await evaluate(afterPaint);
    const { data } = await send('Page.captureScreenshot', { clip, captureBeyondViewport: true });
    return pngPixels(Buffer.from(data, 'base64')).flat(2);
  };
  const style = `document.querySelector('#tui-preview pre').style`;
  const background = await evaluate(`${style}.background`);
  const plain = (await evaluate(`${style}.background = 'none'`), await shot());
  await evaluate(`${style}.background = ${JSON.stringify(background)}`);
  return (await shot()).some((value, i) => Math.abs(value - plain[i]) > SEEN);
}

export const scrollFrame = ({ evaluate }, to) => evaluate(`(async () => {
  const pre = document.querySelector('#tui-preview pre');
  pre.scrollLeft = ${to === 'end' ? 'pre.scrollWidth' : 0};
  await ${afterPaint};
  return pre.scrollLeft;
})()`);

/** The words of the frame from the column where `marker` starts, rejoined across wraps. From 100 columns a figure is
 * a column beside its paragraph, so its stand-in wraps within that column.
 * @param {string} frame @param {string} marker */
export function columnWords(frame, marker) {
  const lines = frame.split('\n'), at = lines.find((line) => line.includes(marker))?.indexOf(marker) ?? 0;
  return lines.map((line) => line.slice(at, -2)).join('').replace(/\s+/g, '');
}
