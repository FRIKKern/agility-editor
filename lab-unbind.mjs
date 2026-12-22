// LAB, never merge. Runs scripts/dev-binding-name.test.mjs over and over on two versions, side by side under load, and
// writes down each press on "Stop filling this block": where it landed, the step, what was sent, what was shown.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILE = 'scripts/dev-binding-name.test.mjs';
const BEFORE = '27caa4ef32c53146ffc41ab68d5ffaf80097ceec', MAIN = '8abfe2a953caf05ee28ccdcd42fe53a50266e77a';
const base = join(tmpdir(), 'lab');
mkdirSync(base, { recursive: true });

// Runs in the page before anything is pressed. It only reads.
function watch() {
  const lab = window.lab = { log: [], seen: '' };
  new MutationObserver((list) => { for (const { addedNodes: [n] } of list) if (n?.dataset?.blockId === 'h1') add('drawn'); })
    .observe(document.querySelector('[data-slot=agility-canvas]'), { childList: true });
  const UNBIND = '#field-binding ui-button[aria-label="Stop filling this block"] [data-slot=button]';
  const now = () => Math.round(performance.now());
  const tag = (n) => n?.outerHTML ? `${n.outerHTML.split('>')[0]}>`.slice(0, 160) : String(n?.nodeName);
  const state = () => {
    const b = document.querySelector(UNBIND), r = b?.getBoundingClientRect(), e = document.querySelector('bp-agility');
    return { top: r && Math.round(r.top * 10) / 10, h: r && Math.round(r.height * 10) / 10,
      said: document.getElementById('draft-error')?.textContent, off: b?.hasAttribute('data-disabled'),
      ro: e?.readOnly, scroll: Math.round(scrollY), bound: e?.section?.blocks.find((x) => x.id === 'p1')?.binding?.field ?? null };
  };
  const add = (what, more = {}) => lab.log.push({ t: now(), what, ...more, ...state() });
  for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, (e) => {
    const b = document.querySelector(UNBIND);
    add(type, { on: b?.contains(e.target) ? 'UNBIND' : tag(e.target), x: Math.round(e.clientX), y: Math.round(e.clientY) });
  }, true);
  addEventListener('bp-agility:ops', (e) => add('ops', { ops: e.detail?.ops?.map((o) => o.op) }), true);
  addEventListener('bp-agility:error', (e) => add('error', { message: e.detail?.message }), true);
  const real = window.fetch;
  window.fetch = async (path, init) => {
    if (init?.method !== 'PUT') return real(path, init);
    const p1 = JSON.parse(init.body).section?.blocks.find((x) => x.id === 'p1');
    add('PUT', { sent: p1?.binding?.field ?? null });
    const answer = await real(path, init);
    add('answer', { status: answer.status });
    return answer;
  };
  const frame = () => {
    const s = state(), key = JSON.stringify(s);
    if (key !== lab.seen) { lab.seen = key; add('frame'); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function plant(source, still) {
  const swap = (from, to) => {
    if (source.split(from).length !== 2) throw new Error(`not once: ${from}`);
    source = source.replace(from, () => to);
  };
  swap("  await click(PARAGRAPH);\n", `  await evaluate(${JSON.stringify(`(${watch})()`)});\n  await click(PARAGRAPH);\n`);
  const press = still ? 'await pressWhenStill(tab, UNBIND);'
    : `const b = await evaluate(\`(() => { const r = document.querySelector('\${UNBIND}').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, at: Math.round(performance.now()) }; })()\`);
    rec.box = b;
    const opts = { x: b.x, y: b.y, button: 'left', clickCount: 1 };
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x, y: b.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...opts });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...opts });`;
  // What the author sees when the save has ended: is the focused control in the window?
  swap("  await evaluate(`document.querySelector('${UNBIND}').focus()`);\n", `  const seen = await evaluate(\`(() => {
    const at = document.activeElement, r = at.getBoundingClientRect();
    return { on: at.closest('ui-button')?.getAttribute('aria-label') ?? at.dataset.slot ?? at.localName,
      top: Math.round(r.top), inside: r.top >= 0 && r.bottom <= innerHeight }; })()\`);
  await evaluate(\`document.querySelector('\${UNBIND}').focus()\`);\n`);
  swap("  await click(UNBIND);\n  await until(words, ([text, binding]) => text === STORED"
    + " && binding.endsWith('not filled from a field'));\n",
  `  const rec = { seen };
  try {
    ${press}
    await until(words, ([text, binding]) => text === STORED && binding.endsWith('not filled from a field'));
    rec.ok = true;
  } catch (error) { rec.ok = false; rec.why = error.message; throw error; }
  finally {
    await until(() => evaluate("document.querySelector('bp-agility').readOnly === false"), Boolean);
    rec.log = await evaluate('window.lab.log');
    rec.shown = await words();
    rec.stored = (await (await fetch(draftUrl)).json()).section.blocks.find((x) => x.id === 'p1').binding ?? null;
    (await import('node:fs')).writeFileSync(process.env.LAB_OUT, JSON.stringify(rec));
  }
`);
  return source;
}

const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const KINDS = [['before978', BEFORE, false], ['main', MAIN, false], ['fix', 'fix', false], ['fix', 'fix', false]];
sh('git', ['fetch', '-q', '--depth', '1', 'origin', BEFORE, MAIN]);
for (const sha of [BEFORE, MAIN, 'fix']) {
  const dir = join(base, sha);
  if (existsSync(dir)) continue;
  sh('git', ['worktree', 'add', '-q', '--detach', dir, sha === 'fix' ? MAIN : sha]);
  sh('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], dir);
}
for (const file of ['src/canvas/figure.js', 'src/canvas/picture-room.js']) cpSync(file, join(base, 'fix', file));
const STAY = 'scripts/dev-panel-stays-put.test.mjs';
for (const sha of [BEFORE, MAIN, 'fix']) {
  cpSync(STAY, join(base, sha, STAY));
  for (let i = 0; i < 3; i++) {
    const { stdout, status } = spawnSync(process.execPath, ['--test', STAY], { cwd: join(base, sha), encoding: 'utf8' });
    console.log('STAY', sha.slice(0, 8), status, stdout.split('\n').filter((l) => /^\s*# (?!Sub|Chrome)|error:/.test(l)
      && !/# (tests|suites|pass|fail|cancel|skip|todo|dur)/.test(l)).map((l) => l.trim()).join(' | '));
  }
}
for (const sha of [MAIN, 'fix']) {
  for (const f of ['test-support/text-owner-panel.mjs', 'test-support/text-owner-cases.mjs']) cpSync(f, join(base, sha, f));
  const began = Date.now(), { stdout, status } = spawnSync(process.execPath, ['scripts/text-owner.mjs', '--only', 'press on a panel'],
    { cwd: join(base, sha), encoding: 'utf8' });
  console.log('SHARED', sha.slice(0, 8), status, Date.now() - began, 'ms', stdout.split('\n').filter((l) => /TEXT-OWNER|^pass|^RED|duration_ms: \d{4}|of \d+ pass/.test(l)).join(' | '));
}
for (const [kind, sha, still] of KINDS)
  writeFileSync(join(base, sha, `scripts/lab-${kind}.test.mjs`), plant(readFileSync(join(base, sha, FILE), 'utf8'), still));

let seq = 0;
const all = [];
function once(kind, sha, load) {
  const out = join(base, `${++seq}.json`);
  return new Promise((done) => {
    let text = '';
    const child = spawn(process.execPath, ['--test', `scripts/lab-${kind}.test.mjs`],
      { cwd: join(base, sha), env: { ...process.env, LAB_OUT: out } });
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('close', (code) => {
      const rec = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
      const at = rec ? rec.log.findLastIndex((e) => e.what === 'pointerdown') : -1;
      const tail = rec ? rec.log.slice(Math.max(0, rec.log.findLastIndex((e) => e.what === 'PUT' && e.sent) - 2)) : [];
      const down = rec?.log[at];
      const row = { kind, load, code, pressed: !!rec, ok: rec?.ok, seen: rec?.seen, draws: rec && rec.log.slice(0, at).filter((e) => e.what === 'drawn').length, down: down?.on,
        moved: rec?.box && down ? Math.round((down.top - rec.box.top) * 10) / 10 : undefined,
        step: tail.some((e) => e.what === 'ops' && e.ops?.includes('clear-block-binding')),
        sentEmpty: tail.some((e) => e.what === 'PUT' && e.sent === null), stored: rec?.stored, shown: rec?.shown };
      all.push(row);
      console.log(JSON.stringify({ ...row, shown: row.ok ? undefined : row.shown }));
      if (rec && (!rec.ok || down?.on !== 'UNBIND' || row.moved)) console.log('DETAIL', JSON.stringify({ kind, box: rec.box, why: rec.why, tail }));
      if (!rec) console.log('NO PRESS', text.slice(0, 1500));
      done();
    });
  });
}
async function phase(load, minutes) {
  const end = Date.now() + minutes * 60000;
  let turn = 0;
  await Promise.all(Array.from({ length: load }, async () => {
    while (Date.now() < end) { const [kind, sha] = KINDS[turn++ % KINDS.length]; await once(kind, sha, load); }
  }));
}
await phase(3, Number(process.env.LAB_A ?? 1.5));
await phase(7, Number(process.env.LAB_B ?? 0.01));
for (const load of [3, 7]) for (const [kind] of KINDS.slice(0, 3)) {
  const rows = all.filter((r) => r.kind === kind && r.load === load && r.pressed);
  console.log('TOTAL', JSON.stringify({ kind, atOnce: load, presses: rows.length, failed: rows.filter((r) => !r.ok).length,
    focusedOutsideWindow: rows.filter((r) => !r.seen?.inside).length, beside: rows.filter((r) => r.down !== 'UNBIND').length, movedAfterMeasure: rows.filter((r) => r.moved).length,
    onButtonNoStep: rows.filter((r) => r.down === 'UNBIND' && !r.step).length,
    stepNotStored: rows.filter((r) => r.step && r.stored).length,
    neverPressed: all.filter((r) => r.kind === kind && r.load === load && !r.pressed).length }));
}
