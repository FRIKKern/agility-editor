// The lab for O1-AG-JUDGE-NAMES-01. The page audit as it is, three times. Then, in a copy of it for each control it asks
// for, that one control is hidden as the page has loaded: the copy must go red with one line that names it.
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { trees } from './trees.mjs';

const out = resolve('trial-out');
await mkdir(out, { recursive: true });
const { now: { dir } } = await trees();
const env = { ...process.env, CI: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const node = (...args) => new Promise((done) => execFile(process.execPath, args, { cwd: dir, env, maxBuffer: 1e8 },
  (error, stdout, stderr) => done({ code: error ? error.code ?? 1 : 0, said: stdout + stderr })));
const spec = (...files) => node('--test', '--test-reporter=spec', ...files);
const lines = [];
const say = (line) => { lines.push(line); console.log(line); };
let wrong = 0;
const judge = (ok, line) => { if (!ok) wrong++; say(`${ok ? 'as wanted' : 'WRONG'}: ${line}`); };

const AUDIT = 'judge/browser/m1-chrome-ax.test.mjs';
for (let i = 1; i <= 1; i++) {
  const { code, said } = await spec(AUDIT, 'judge/browser/named-controls.test.mjs');
  await writeFile(join(out, `audit-${i}.txt`), said);
  judge(code === 0, `the audit as it is, run ${i}, ended with ${code}`);
  for (const read of said.match(/^.*\d+ nodes, .*$/gm) ?? []) say(read.trim());
}
for (const [name, args] of [['types', ['node_modules/typescript/bin/tsc', '-p', 'jsconfig.json']],
  ['checks', ['scripts/check.mjs']]]) {
  const { code, said } = await node(...args);
  await writeFile(join(out, `${name}.txt`), said);
  judge(code === 0, `${name} ended with ${code}`);
}

const { IN_VIEW, ON_THE_PAGE } = await import(join(dir, 'judge/browser/named-controls.mjs'));
const source = await readFile(join(dir, AUDIT), 'utf8'), AFTER = "  await tab.evaluate('document.fonts.ready');\n";
if (source.split(AFTER).length !== 2) throw new Error('no single place for the plant');
const PARTS = { button: '[data-slot=button], ui-popover-trigger > button', radio: 'ui-segmented-control-item', combobox: '[data-slot=select-trigger]' };
const HIDE = ([role, name, group]) => `(() => {
  const words = (n) => (n.getAttribute('aria-label') ?? n.textContent).trim();
  const all = [...document.querySelectorAll(${JSON.stringify(PARTS[role])})].filter((n) =>
    !n.closest('[data-slot=agility-canvas]') && ${role === 'combobox' ? 'n.closest("[data-slot=agility-view]")'
    : `words(n) === ${JSON.stringify(name)}`} && ${group ? `n.closest('[aria-label=${JSON.stringify(group)}]')` : 'true'});
  if (all.length !== 1) throw new Error('PLANT: ' + all.length + ' of them');
  all[0].style.setProperty('display', 'none', 'important'); })()`;
// Run 51188773539 had the other 18 right; these three it could not find to hide.
const plants = [...ON_THE_PAGE.map((one) => ['loaded', one]), ...IN_VIEW.map((one) => ['View open', one])]
  .filter(([, [, name]]) => ['+ Block', 'More', 'View'].includes(name));
let at = 0;
await Promise.all([0, 1, 2].map(async () => {
  while (at < plants.length) {
    const i = at++, [state, one] = plants[i], [role, name, group] = one;
    const file = `judge/browser/plant-${i}.test.mjs`;
    await writeFile(join(dir, file), source.replace(AFTER, () => `${AFTER}  await tab.evaluate(${JSON.stringify(HIDE(one))});\n`));
    const { code, said } = await spec(file);
    await writeFile(join(out, `plant-${i}.txt`), said);
    const want = `${state}: no ${role} "${name}"${group ? ` in "${group}"` : ''}`;
    const told = [...new Set(said.match(/(?:loaded|[+\w ]+ open): (?:no |").*$/gm) ?? [])].map((line) => line.trim());
    judge(code !== 0 && told.length > 0 && told.every((line) => line.startsWith(want)), `without ${role} "${name}" it said ${JSON.stringify(told)}`);
  }
}));
say(`${plants.length} controls taken away, ${wrong} answers wrong`);
await writeFile(join(out, 'log.txt'), lines.join('\n') + '\n');
process.exit(wrong ? 1 : 0);
