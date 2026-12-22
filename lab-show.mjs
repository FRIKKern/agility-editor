import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const MAIN = '60efd6fd1298fb79245a135dc5286534fb3e0497', FIX = '8abfe2a953caf05ee28ccdcd42fe53a50266e77a';
const base = '/tmp/show'; mkdirSync(base, { recursive: true });
function watch(SHOW) {
  const lab = window.lab = { log: [], seen: '' };
  const q = (s) => document.querySelector(s), tag = (n) => n?.outerHTML ? n.outerHTML.split('>')[0].slice(0, 140) : String(n?.nodeName);
  const state = () => { const r = q(SHOW)?.getBoundingClientRect(); return { top: r && Math.round(r.top * 10) / 10, h: r && Math.round(r.height),
    y: Math.round(scrollY), page: document.documentElement.scrollHeight, canvas: Math.round(q('[data-slot=agility-canvas]').getBoundingClientRect().height),
    stage: Math.round(q('[data-slot=agility-mail-stage]')?.getBoundingClientRect().height ?? -1), mailHidden: q('#mail-preview')?.hidden,
    active: document.activeElement?.dataset?.blockId ?? tag(document.activeElement).slice(0, 50),
    pics: [...document.querySelectorAll('[data-slot=agility-canvas] img')].map((i) => [i.getAttribute('src').slice(-12), i.complete, i.naturalWidth, i.style.aspectRatio].join(' ')).join() }; };
  const add = (what, more = {}) => lab.log.push({ t: Math.round(performance.now()), what, ...more, ...state() });
  for (const type of ['pointerdown', 'pointerup', 'click', 'focusin']) addEventListener(type, (e) => add(type,
    { on: q(SHOW)?.contains(e.target) ? 'SHOW' : tag(e.target), x: Math.round(e.clientX ?? 0), y0: Math.round(e.clientY ?? 0) }), true);
  addEventListener('load', (e) => { if (/img|iframe/.test(e.target.localName)) add('load ' + e.target.localName); }, true);
  new MutationObserver((l) => { if (l.some((m) => m.addedNodes.length)) add('canvas drawn'); }).observe(q('[data-slot=agility-canvas]'), { childList: true });
  add('start');
  const frame = () => { const s = JSON.stringify(state()); if (s !== lab.seen) { lab.seen = s; add('frame'); } if (window.lab === lab) requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
}
function plant(s) {
  const from = `      await press(MAIL_SHOW);
      await until(() => evaluate(\`document.activeElement?.dataset.blockId === '\${ID}'
        && \${query(WEB)}.getAttribute('aria-selected') === 'true' && document.getElementById('mail-preview').hidden\`),
      Boolean);
`;
  if (s.split(from).length !== 2) throw new Error('not once');
  return s.replace(from, () => `      { const rec = { tag };
      try {
        await evaluate(\`(${watch})(\${JSON.stringify(MAIL_SHOW)})\`);
        await scroll(MAIL_SHOW);
        rec.box = await evaluate(\`(() => { const r = \${query(MAIL_SHOW)}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, t: Math.round(performance.now()) }; })()\`);
        const opts = { x: rec.box.x, y: rec.box.y, button: 'left', clickCount: 1 };
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rec.box.x, y: rec.box.y });
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...opts });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...opts });
${from.split('\n').slice(1).join('\n')}
        rec.ok = true;
      } catch (e) { rec.why = e.message; throw e; }
      finally { rec.log = await evaluate('window.lab.log').catch(() => []); rec.end = await evaluate(\`({ active: document.activeElement?.outerHTML.slice(0, 160), hidden: document.getElementById('mail-preview').hidden, sel: document.querySelector('bp-agility').selected })\`).catch(() => null);
        (await import('node:fs')).appendFileSync(process.env.LAB_OUT, JSON.stringify(rec) + '\\n'); } }
`);
}
// The control: scroll to Show, press nothing for 500 ms, and say whether it moved. Then press it once it is drawn.
function control(s) {
  const from = '      await press(MAIL_SHOW);\n';
  if (s.split(from).length !== 2) throw new Error('not once');
  return s.replace("import { freePort } from", 'import { freePort, pressWhenStill } from').replace(from, () => `      { const rec = { tag };
        await evaluate(\`(${watch})(\${JSON.stringify(MAIL_SHOW)})\`);
        await scroll(MAIL_SHOW);
        rec.box = await evaluate(\`(() => { const r = \${query(MAIL_SHOW)}.getBoundingClientRect(); return { top: r.top, t: Math.round(performance.now()) }; })()\`);
        await setTimeout(500);
        const now = await evaluate(\`\${query(MAIL_SHOW)}.getBoundingClientRect().top\`);
        rec.log = await evaluate('window.lab.log');
        rec.jumped = now !== rec.box.top || rec.log.some((e) => e.t > rec.box.t && Math.abs(e.top - rec.box.top) > 0.2);
        rec.ok = true;
        (await import('node:fs')).appendFileSync(process.env.LAB_OUT, JSON.stringify(rec) + '\\n');
        await pressWhenStill(tab, MAIL_SHOW); }
`);
}
const sh = (c, a, cwd) => execFileSync(c, a, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
sh('git', ['fetch', '-q', '--depth', '1', 'origin', MAIN, FIX]);
for (const sha of [MAIN, FIX]) {
  const dir = join(base, sha); sh('git', ['worktree', 'add', '-q', '--detach', dir, sha]); sh('cp', ['-r', 'node_modules', dir]);
  writeFileSync(join(dir, 'scripts/lab-control.test.mjs'), control(readFileSync(join(dir, 'scripts/dev-empty-image.test.mjs'), 'utf8')));
  writeFileSync(join(dir, 'scripts/lab-still.test.mjs'), readFileSync('scripts/dev-empty-image.test.mjs'));
  writeFileSync(join(dir, 'scripts/lab-show.test.mjs'), plant(readFileSync(join(dir, 'scripts/dev-empty-image.test.mjs'), 'utf8')));
}
const all = []; let seq = 0, details = 0;
const FILES = { raw: 'dev-empty-image', still: 'lab-still', control: 'lab-control' };
const once = (kind, sha, load) => new Promise((done) => {
  const out = join(base, `${++seq}.jsonl`); let text = '';
  const c = spawn(process.execPath, ['--test', '--test-reporter=tap', `scripts/${FILES[kind.split('-')[1]] ?? 'lab-show'}.test.mjs`], { cwd: join(base, sha), env: { ...process.env, LAB_OUT: out } });
  c.stdout.on('data', (d) => { text += d; });
  c.on('close', (code) => {
    const recs = existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    for (const r of recs) {
      const down = r.log.find((e) => e.what === 'pointerdown'), up = r.log.find((e) => e.what === 'pointerup'), click = r.log.find((e) => e.what === 'click');
      Object.assign(r, { kind, load, down: down?.on, up: up?.on, click: click?.on, moved: down ? Math.round((down.top - r.box.top) * 10) / 10 : null,
        drawn: r.log.some((e) => e.what === 'canvas drawn'), loading: r.log.some((e) => / false /.test(e.pics)), ratio: r.log.some((e) => /auto/.test(e.pics)) });
      if (r.jumped || !r.ok || (r.jumped === undefined && r.down !== 'SHOW')) { if (details++ < 14) console.log('DETAIL', JSON.stringify(r)); }
    }
    all.push({ kind, load, code, recs });
    if (code && !recs.some((r) => !r.ok)) console.log('OTHER', kind, text.split('\n').filter((l) => /error:|image.*mjs:\d+|still.*mjs:\d+/.test(l)).slice(0, 4).join(' '));
    done();
  });
});
const K = [['main-raw', MAIN], ['main-still', MAIN], ['before980-raw', FIX], ['main-control', MAIN], ['before980-control', FIX]];
const phase = async (load, min) => { const end = Date.now() + min * 60000; let turn = 0;
  await Promise.all(Array.from({ length: load }, async () => { while (Date.now() < end) { const [k, s] = K[turn++ % K.length]; await once(k, s, load); } })); };
await phase(7, 10.5);
for (const load of [7]) for (const [kind] of K) {
  const runs = all.filter((r) => r.kind === kind && r.load === load), p = runs.flatMap((r) => r.recs), n = (f) => p.filter(f).length;
  console.log('TOTAL', JSON.stringify({ kind, atOnce: load, runs: runs.length, redRuns: runs.filter((r) => r.code).length, presses: p.length, failed: n((r) => !r.ok), jumpedWithoutPress: n((r) => r.jumped),
    downBeside: n((r) => r.down !== 'SHOW'), upBeside: n((r) => r.up !== 'SHOW'), clickOther: n((r) => r.click !== 'SHOW'), movedAfterMeasure: n((r) => r.moved),
    canvasDrawn: n((r) => r.drawn), pictureLoading: n((r) => r.loading), ratio: n((r) => r.ratio) }));
}
