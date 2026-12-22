import { readFileSync, writeFileSync } from 'node:fs';
const [, , how, dir] = process.argv;
const edit = (file, pairs) => { let s = readFileSync(`${dir}/${file}`, 'utf8');
  for (const [a, b] of pairs) { if (s.split(a).length !== 2) throw new Error(`not once: ${a}`); s = s.replace(a, () => b); }
  writeFileSync(`${dir}/${file}`, s); };
// The second press of the third round is sent nowhere.
if (how === 'nothing') edit('test-support/text-owner-panel.mjs', [["      for (const type of ['mousePressed', 'mouseReleased']) {",
  "      for (const type of presses === 5 ? [] : ['mousePressed', 'mouseReleased']) {"]]);
// The page keeps the picture element when it draws, on main without #993.
if (how === 'keeps') edit('src/element/bp-agility.js', [
  ['      const painted = renderCanvas(', "      const kept = new Map([...canvas.querySelectorAll('img')].map((i) => [i.getAttribute('src'), i]));\n      const painted = renderCanvas("],
  ['      if (!painted || gen !== this.#renderGen) return;\n', "      if (!painted || gen !== this.#renderGen) return;\n      for (const i of canvas.querySelectorAll('img')) { const old = kept.get(i.getAttribute('src')); if (old) i.replaceWith(old); }\n"]]);
