import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { slowWriter } from '../test-support/slow-save.mjs';
for (const answer of [0, 1500]) for (const between of [0, 120]) for (const opened of [true, false])
  test(`answer ${answer}, ${between} ms between presses, text ${opened ? 'open' : 'closed'}`, { timeout: 60000 }, async (t) => {
    const p = await slowWriter(t);
    await p.begin();
    await p.slow(answer);
    await p.race('\nOne\nTwo', 50);
    if (!opened) await p.press('Escape');
    await p.evaluate(`(() => { window.seen = []; const at = performance.now();
      const say = (n) => n?.closest ? (n.closest('[data-block-id]')?.dataset.blockId ?? n.dataset?.slot ?? n.localName) + '/' + n.localName : String(n);
      for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'focusin', 'blur', 'bp-agility:ops', 'bp-agility:error', 'bp-agility:edit-block'])
        window.addEventListener(type, (ev) => seen.push([Math.round(performance.now() - at), type, say(ev.target), ev.detail?.message ?? '',
          document.querySelector('bp-agility').selected.join('+')].join(' ')), true); })()`);
    await p.open('p2', between);
    await sleep(300);
    const focus = await p.evaluate(`(() => { const n = document.activeElement; return n.outerHTML.slice(0, 160); })()`);
    await p.press('End');
    await p.race('Three', 50);
    await p.press('Escape');
    for (const line of await p.evaluate('seen')) t.diagnostic('  ' + line);
    t.diagnostic('focus: ' + focus);
    t.diagnostic('RESULT ' + JSON.stringify((await p.three())[1]));
  });
