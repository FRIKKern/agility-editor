// The writing page's pictures, both editions, on the tree asked for.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { trees } from './trees.mjs';
const { now, panel } = await trees();
let bad = 0;
mkdirSync('trial-out', { recursive: true });
const env = { ...process.env, CI: '1' };
const go = (name, cwd, files, more = []) => { const from = Date.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...more, ...files],
    { cwd, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000, env });
  writeFileSync(`trial-out/${name}.txt`, `${stdout}${stderr}
${name} took ${Date.now() - from} ms`); bad += status ?? 1; };
const dev = (...names) => names.map((name) => `scripts/dev-${name}.test.mjs`);
// The Apply test, telling where all stands if the button can't be pressed.
const TELL = `await pressWhenStill(tab, button).catch(async (error) => { console.log('REACH', await tab.evaluate(\`(() => {
  const r = (n) => { const b = document.querySelector(n)?.getBoundingClientRect(); return b && [b.left, b.top, b.right, b.bottom].map(Math.round); }, p = document.querySelector('.inspector');
  return JSON.stringify({ apply: r('.inspector ui-button[aria-label=Apply] [data-slot=button]'), panel: r('.inspector'), a1: r('[data-block-id=a1]'), page: [scrollY, document.documentElement.scrollHeight, innerHeight],
    inside: [p.scrollTop, p.scrollHeight, p.clientHeight], style: p.style.cssText, marks: p.getAttributeNames().join(' '), focus: document.activeElement.outerHTML.slice(0, 120),
    text: !!document.querySelector('[data-slot=agility-text]') }); })()\`)); throw error; });`;
for (const dir of [now.dir, panel.dir]) { const at = `${dir}/scripts/dev-inspector-reach.test.mjs`;
  writeFileSync(at.replace('dev-', 'told-'), readFileSync(at, 'utf8').replace('await pressWhenStill(tab, button);', () => TELL)); }
go('edges', now.dir, ['src/element/writing-page-order.test.mjs', 'src/chrome/writing-page.test.mjs', ...dev('writing-edges', 'viewport', 'writing-page')], ['--test-concurrency=4']);
for (const again of [1, 2, 3]) for (const [name, { dir }] of Object.entries({ look: now, panel })) go(`reach-${name}-${again}`, dir, ['scripts/told-inspector-reach.test.mjs'], ['--test-name-pattern=Apply returns focus']);
go('repo', now.dir, [resolve('scripts/author-trial/repo.mjs')]);
for (const name of ['lab', 'large', 'forced']) if (existsSync(`out-${name}`)) cpSync(`out-${name}`, `trial-out/${name}`, { recursive: true });
process.exit(bad ? 1 : 0);
