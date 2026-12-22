// The red of "tests 4 of 8": the press on Email right after a reload at 390 px, light, 200 % text, many times over, three
// at a time as in the job. Where Email stood from the first paint on, where the press went, and what was chosen.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ openEditor }, { ciFont }] = await Promise.all([at('test-support/dev-editor-tab.mjs'), at('test-support/chrome-env.mjs')]);
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]', TIMES = Number(process.env.TIMES ?? 15);
const WATCH = `(() => { const now = () => Math.round(performance.now()); window.told = []; let last = '';
  const tell = (what) => { if (told.length < 80) told.push(now() + ' ' + what); };
  const box = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height]
    .map((n) => Math.round(n * 10) / 10).join(',') : '-'; };
  const step = () => { const seen = 'email ' + box('${EMAIL}') + ' header ' + box('.top') + ' bar ' + box('[data-slot=agility-bar]')
    + ' defined ' + !!customElements.get('ui-segmented-control'); if (seen !== last) tell(last = seen);
    if (performance.now() < 9000) requestAnimationFrame(step); };
  requestAnimationFrame(step);
  document.fonts?.addEventListener('loadingdone', (e) => tell('fonts ' + e.fontfaces.map((f) => f.family + ' ' + f.weight)));
  const name = (n) => n?.closest?.('[value]')?.getAttribute('value') ?? n?.id ?? n?.localName;
  for (const type of ['pointerdown', 'pointerup', 'click', 'pointercancel', 'valuechange', 'change', 'input', 'scroll'])
    window.addEventListener(type, (e) => tell(type + ' on ' + name(e.target) + '/' + (e.target.dataset?.slot ?? e.target.localName)
      + ' ' + [e.clientX, e.clientY] + ' ' + (e.defaultPrevented ? 'prevented' : '')), true);
  window.addEventListener('error', (e) => tell('ERROR ' + e.message));
})()`;
const LOOK = `(() => { const el = document.querySelector('${EMAIL}'), r = el.getBoundingClientRect(),
  hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return JSON.stringify({ t: Math.round(performance.now()), email: [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10),
    under: el.contains(hit) || hit === el ? 'email' : hit?.outerHTML.slice(0, 90), inside: r.top >= 0 && r.bottom <= innerHeight,
    checked: el.getAttribute('aria-checked'), chosen: el.closest('ui-segmented-control').value, fonts: document.fonts.status,
    frame: !!document.querySelector('#mail-preview iframe'), srcdoc: !!document.querySelector('#mail-preview iframe')?.srcdoc,
    busy: !!document.querySelector('[data-slot=agility-surface-parity]')?.hasAttribute('aria-busy'), scroll: scrollY }); })()`;
test('the press on Email', { concurrency: 3 }, async (t) => {
  await Promise.all(Array.from({ length: TIMES }, (_, i) => t.test(`${i + 1}`, { timeout: 60000 }, async (s) => {
    const edit = (section) => { section.blocks.find(({ type }) => type === 'action').href = 'https://example.test/guide'; };
    const tab = await openEditor(s, 390, 'light', edit), { send, evaluate, click } = tab, lines = [];
    await ciFont(send);
    await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
    await send('Page.reload');
    await tab.ready();
    lines.push(`press ${await evaluate(LOOK)}`);
    await click(EMAIL);
    await pause(1000);
    const after = await evaluate(LOOK);
    lines.push(`+1 s ${after}`);
    let came = JSON.parse(after).srcdoc && !JSON.parse(after).busy;
    for (let n = 0; n < 60 && !came; n++) { await pause(100); const now = JSON.parse(await evaluate(LOOK)); came = now.srcdoc && !now.busy; }
    const end = await evaluate(LOOK);
    lines.push(`${came ? 'CAME' : 'MISSED'} ${end}`);
    s.diagnostic(lines[2].slice(0, 6) + ` #${i + 1}`);
    if (!came || i < 2) for (const line of [...lines, ...await evaluate('told')]) s.diagnostic(line.slice(0, 260));
    else s.diagnostic(lines[0].slice(0, 260));
  })));
});
