// Lab only: is the height missing because the page let it go, or because the test looked before the page's scripts ran?
import { test } from 'node:test';
import { EDITOR } from '../test-support/dev-looks.mjs';
import { gate, reader } from '../test-support/why-reader.mjs';

const RECORD = `window.told = []; { const note = (what) => told.push([what, Math.round(performance.now())]);
  document.addEventListener('readystatechange', () => note(document.readyState));
  let last = ''; new MutationObserver(() => { const now = document.querySelector('bp-agility')?.style.minBlockSize ?? '';
    if (now !== last) note('height ' + (now || 'gone')); last = now;
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] }); }`;
for (const [script, turns] of [[0, 12], [1500, 2]]) {
  test(`script held ${script} ms`, { timeout: 400000 }, async (t) => {
    const me = await reader(t, [1440, 'wide', 'light', 16]);
    await me.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORD });
    for (let turn = 1; turn <= turns; turn++) {
      const page = gate();
      Object.assign(me.late, { page: page.kept, script });
      await me.reload();
      const [height, ms, state] = await me.evaluate(`[${EDITOR}.style.minBlockSize, performance.now(),
        document.readyState]`);
      // Two turns wait the whole limit out, the others a moment.
      const whole = turn > turns - 2;
      if (whole) await me.wait("told.some(([what]) => what === 'height gone')", 30000);
      else await me.wait("told.some(([what]) => what.startsWith('height'))");
      console.log(`WHY ${script} ${turn} looked at ${Math.round(ms)} (${state}): "${height}"; the page: ${
        JSON.stringify(await me.evaluate('told'))}`);
      page.open();
      await me.ready();
    }
  });
}
