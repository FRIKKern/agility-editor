// Lays the filmed movements side by side: each at real speed, then its telling part at a quarter of the speed.
//   node film.mjs <folder with film/ and label-*.png> <out.mp4>
// Every clip starts from the press, so both editors get the same movement at the same moment.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [dir, out] = process.argv.slice(2).map((p) => resolve(p)), FF = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';
const CUTS = { // ms from the press: [real speed from, to, a quarter from, to]
  slow: [-200, 3100, 1300, 2600], fast: [-150, 1300, 50, 950], corner: [-200, 2300, 900, 1800],
  write: [-200, 2000, -20, 480], choose: [-200, 1900, -50, 250], add: [-200, 2500, 1450, 1900],
};
const work = join(dir, 'cut'); mkdirSync(work, { recursive: true });
const ff = (args) => execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
function list(editor, move, from, to, slow) {
  const base = join(dir, 'film', `${editor}-${move}`), { frames } = JSON.parse(readFileSync(join(base, 'frames.json'), 'utf8'));
  const first = Math.max(0, frames.findLastIndex((f) => f.ms <= from)), used = frames.filter((f, i) => i >= first && (i === first || f.ms < to)), lines = ['ffconcat version 1.0'];
  used.forEach((f, i) => { const start = Math.max(from, f.ms), end = used[i + 1] ? Math.max(from, used[i + 1].ms) : to; lines.push(`file '${join(base, f.file)}'`, `duration ${(Math.max(0.0005, (end - start) / 1000) * slow).toFixed(5)}`); });
  lines.push(`file '${join(base, used.at(-1).file)}'`);
  const file = join(work, `${editor}-${move}-${slow}.txt`); writeFileSync(file, lines.join('\n')); return file;
}
const clips = [];
let total = 0;
for (const [move, [a, b, c, d]] of Object.entries(CUTS)) {
  if (!['Agility', 'Fluid'].every((e) => existsSync(join(dir, 'film', `${e}-${move}`, 'frames.json')))) { console.log(`no film of ${move}`); continue; }
  for (const [from, to, slow] of [[a, b, 1], [c, d, 4]]) {
    const clip = join(work, `${move}-${slow}.mp4`), secs = (to - from) / 1000 * slow; total += secs;
    ff(['-f', 'concat', '-safe', '0', '-i', list('Agility', move, from, to, slow), '-f', 'concat', '-safe', '0', '-i', list('Fluid', move, from, to, slow), '-loop', '1', '-i', join(dir, `label-${slow}.png`),
      '-filter_complex', '[0:v]fps=60,scale=958:-2:flags=lanczos,pad=960:600:0:0:0x888888[l];[1:v]fps=60,scale=958:-2:flags=lanczos,pad=960:600:2:0:0x888888[r];[l][r]hstack[v];[2:v]fps=60,scale=1920:40[t];[v][t]vstack=shortest=1,format=yuv420p[o]',
      '-map', '[o]', '-t', secs.toFixed(3), '-r', '60', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', clip]);
    clips.push(clip);
  }
}
if (!clips.length) throw new Error('nothing was filmed');
writeFileSync(join(work, 'all.txt'), clips.map((c) => `file '${c}'`).join('\n'));
ff(['-f', 'concat', '-safe', '0', '-i', join(work, 'all.txt'), '-c', 'copy', '-movflags', '+faststart', out]);
console.log(`${out}: ${clips.length} clips, ${total.toFixed(1)} s`);
