// One file, ten times on each commit, five at a time. It tells what the press met, and where all stood.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { trees } from './trees.mjs';
const { now, main } = await trees();
let bad = 0;
mkdirSync('trial-out', { recursive: true });
const TOLD = `    const tap = async (target) => {
      await evaluate(\`document.querySelector(\${JSON.stringify(target)}).scrollIntoView({ block: 'nearest' })\`);
      tap.at = await evaluate(\`(() => { const at = document.querySelector(\${JSON.stringify(target)}), r = at.getBoundingClientRect(); window.met = [];
        const name = (n) => (n.closest('[data-block-id]')?.dataset.blockId ?? '') + ' ' + n.localName + '.' + (n.dataset?.slot ?? n.id);
        for (const type of ['pointerdown', 'click', 'scroll']) addEventListener(type, (e) => met.push([type, Math.round(e.clientX ?? 0), Math.round(e.clientY ?? 0),
          type === 'scroll' ? '-' : name(e.target), 'scrollY', Math.round(scrollY), 'switch top', Math.round(at.getBoundingClientRect().top)].join(' ')), { capture: true });
        return ['switch', r.left, r.top, r.width, r.height, 'scrollY', scrollY, 'window', innerWidth].map((n) => n.toFixed ? Math.round(n) : n).join(' '); })()\`);
      await click(target);
    };
`;
const MENDED = `    const tap = async (target) => {
      await evaluate(\`document.querySelector(\${JSON.stringify(target)}).scrollIntoView({ block: 'nearest' })\`);
      await pressWhenStill(tab, target);
    };
`;
const files = (dir, mended) => Array.from({ length: 10 }, (_, i) => {
  const at = `scripts/mail-${mended ? 'mended' : 'told'}-${i}.test.mjs`;
  let text = readFileSync(`${dir}/scripts/dev-mail-preview.test.mjs`, 'utf8');
  const from = text.indexOf('    const tap = async (target)'), to = text.indexOf('    const choose =');
  if (from < 0 || to < from) throw new Error('not the file I know');
  text = text.slice(0, from) + (mended ? MENDED : TOLD) + text.slice(to);
  if (mended) text = text.replace('import { freePort, pressInView }', () => 'import { freePort, pressInView, pressWhenStill }');
  else text = text.replace('await until(focused, (id) => id === heading);', () => "await until(focused, (id) => id === heading).catch(async (error) => { console.log('MET', value, tap.at, await evaluate('JSON.stringify(met)')); throw error; });");
  // Frames come late, as on a busy machine: a scroll is drawn a good while after it is asked for.
  const calm = "    const focused = () => evaluate("; if (!text.includes(calm)) throw new Error('no place to slow it');
  text = text.replace(calm, () => `    await send('Emulation.setCPUThrottlingRate', { rate: ${i < 5 ? 3 : 5} });\n` + calm).replace('{ timeout: 60000,', '{ timeout: 150000,');
  writeFileSync(`${dir}/${at}`, text);
  return at;
});
for (const [name, dir, mended] of [['main-as-it-is', main.dir, false], ['pr-as-it-is', now.dir, false], ['pr-mended', now.dir, true]]) {
  const from = Date.now(), { status, stdout, stderr } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', '--test-concurrency=5', ...files(dir, mended)],
    { cwd: dir, encoding: 'utf8', maxBuffer: 1e9, timeout: 190000, env: { ...process.env, CI: '1' } });
  writeFileSync(`trial-out/${name}.txt`, `${stdout}${stderr}\n${name} took ${Date.now() - from} ms`);
  bad += status ?? 1;
}
process.exit(bad ? 1 : 0);
