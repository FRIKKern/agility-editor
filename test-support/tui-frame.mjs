export const afterPaint = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))';
/** Whether a shade shows at one edge of the frame: a 6px strip there, captured with and without the background. */
export async function frameShaded({ evaluate, send }, side) {
  const clip = await evaluate(`(() => {
    const pre = document.querySelector('#tui-preview pre'), box = pre.getBoundingClientRect();
    const x = ${side === 'left' ? 'box.left' : 'box.left + pre.clientWidth - 6'};
    return { x: x + scrollX, y: box.top + scrollY, width: 6, height: pre.clientHeight, scale: 1 };
  })()`);
  const shot = async () => {
    await evaluate(afterPaint);
    return (await send('Page.captureScreenshot', { clip, captureBeyondViewport: true })).data;
  };
  const style = `document.querySelector('#tui-preview pre').style`;
  const background = await evaluate(`${style}.background`);
  const plain = (await evaluate(`${style}.background = 'none'`), await shot());
  await evaluate(`${style}.background = ${JSON.stringify(background)}`);
  return (await shot()) !== plain;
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
