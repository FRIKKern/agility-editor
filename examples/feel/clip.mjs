// Makes the clips and index.html out of what film.mjs saved. It starts no browser, so where the film was made without
// ffmpeg, this makes the clips afterwards, on any machine that has it:
//   node examples/feel/clip.mjs DIR
// One clip for each gesture. In "now" and "soft" it begins on the same frame and is as long, so they can stand side by
// side: index.html plays the two together.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RATE = 60;
export const WAYS = ['now', 'soft'];
export const GESTURES = { text: 'A paragraph goes down past the quote', undo: 'And back, by the button in the row',
  picture: 'The picture goes up past the first paragraph', mind: 'The list is on its way, and you think better of it',
  write: 'A line is written, and taken back' };
const STILLS = { page: 'The page', 'morning-resting': 'Taken, not yet moved', 'morning-lifted': 'Lifted',
  'morning-on-the-way': 'On the way', 'morning-landing': 'Let go, 70 ms in', 'morning-settled': 'Settled',
  'undo-way': 'Undo, 110 ms in', 'undo-shown': 'Undo, 400 ms in', 'undo-done': 'After Undo',
  'lake-lifted': 'The picture, lifted', 'lake-on-the-way': 'The picture, on the way',
  'lake-landing': 'The picture let go, 70 ms in', 'lake-settled': 'The picture, settled', 'list-lifted': 'The list, lifted',
  'list-on-the-way': 'The list, on the way', 'list-going-home': 'Escape, 70 ms in', 'list-landed': 'Escape, 210 ms in',
  'list-home': 'Home again', 'write-open': 'A text is open', 'write-written': 'Written', 'write-undone': 'The words taken back' };

/** What is seen in each sixtieth of a second from `start`: the last frame Chrome had drawn by then. Nothing from before
 * the clip is in it but the page as it stood. `framerate` is said for each picture, or ffmpeg reads them at 25 a second
 * and rounds every time to that.
 * @param {{ file: string, at: number }[]} shots in order @param {number} start @param {number} seconds */
export function frameList(shots, start, seconds) {
  /** @type {{ file: string, count: number }[]} */ const seen = [];
  for (let n = 0, i = 0; n < Math.round(seconds * RATE); n++) {
    while (shots[i + 1] && shots[i + 1].at <= start + n / RATE) i++;
    const last = seen.at(-1);
    if (last?.file === shots[i].file) last.count++; else seen.push({ file: shots[i].file, count: 1 });
  }
  return `ffconcat version 1.0\n${seen.map(({ file, count }) =>
    `file '${file}'\noption framerate ${RATE}\nduration ${(count / RATE).toFixed(6)}\n`).join('')}`;
}

/** @param {string} dir @param {string} name @returns {string | null} what went wrong */
export function makeClip(dir, name) {
  const list = join(dir, `frames-${name}`, 'list.txt');
  const seconds = [...readFileSync(list, 'utf8').matchAll(/^duration (.+)$/gm)].reduce((sum, [, one]) => sum + Number(one), 0);
  const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
    '-vf', `fps=${RATE},tpad=stop=-1:stop_mode=clone,pad=ceil(iw/2)*2:ceil(ih/2)*2`,
    '-frames:v', String(Math.round(seconds * RATE)), '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart',
    join(dir, `${name}.mp4`)], { timeout: 120_000, encoding: 'utf8' });
  if (made.error) return /** @type {any} */ (made.error).code === 'ENOENT' ? 'there is no ffmpeg here' : made.error.message;
  return made.status === 0 ? null : made.stderr.trim() || `ffmpeg ended with ${made.status}`;
}

const readReport = (/** @type {string} */ dir) => {
  const file = join(dir, 'report.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
};

/** Keeps what earlier runs found, so that only what is missing has to be filmed. @param {string} dir
 * @param {string} name @param {'times' | 'clips'} what @param {Record<string, any>} found */
export function note(dir, name, what, found) {
  const report = readReport(dir), own = report[name] ??= {};
  own[what] = { ...own[what], ...found };
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
}

/** index.html, with all that is in `dir` now. @param {string} dir */
export function writeSheet(dir) {
  const report = readReport(dir), has = (/** @type {string} */ file) => existsSync(join(dir, file));
  const pair = (/** @type {number} */ wide, /** @type {(way: string) => string | undefined} */ draw) =>
    `<div class="pair" style="--most:${wide < 600 ? 390 : 900}px">${WAYS.map((way) =>
      `<figure>${draw(way) ?? '<p>Not filmed.</p>'}<figcaption>${way}</figcaption></figure>`).join('')}</div>`;
  const parts = [1440, 390].map((wide) => {
    const name = (/** @type {string} */ way) => `${way}-${wide}`;
    const timed = [...new Set(WAYS.flatMap((way) => Object.keys(report[name(way)]?.times ?? {})))];
    const table = timed.length ? `<table><tr><th></th>${WAYS.map((way) => `<th colspan="3">${way}</th>`).join('')}</tr>
      <tr><th>ms a frame</th>${WAYS.map(() => '<th>median</th><th>slowest</th><th>over 50</th>').join('')}</tr>${
      timed.map((gesture) => `<tr><th>${gesture}</th>${WAYS.map((way) => {
        const t = report[name(way)]?.times?.[gesture];
        return t ? `<td>${t.median}</td><td>${t.slowest}</td><td>${t.over50}</td>` : '<td>–</td><td>–</td><td>–</td>';
      }).join('')}</tr>`).join('')}</table>` : '';
    const clips = Object.entries(GESTURES).map(([gesture, words]) => {
      const file = (/** @type {string} */ way) => `${name(way)}-${gesture}.mp4`;
      if (!WAYS.some((way) => has(file(way)))) return '';
      return `<section><h2>${words}</h2><p><button data-speed="1">Play both</button> <button data-speed="0.25">Slowly</button></p>${
        pair(wide, (way) => has(file(way)) ? `<video src="${file(way)}" muted playsinline preload="auto"></video>` : undefined)}</section>`;
    });
    const stills = Object.entries(STILLS).map(([moment, words]) => {
      const file = (/** @type {string} */ way) => `${name(way)}-${moment}.jpg`;
      if (!WAYS.some((way) => has(file(way)))) return '';
      return `<h3>${words}</h3>${pair(wide, (way) => has(file(way)) ? `<img loading="lazy" src="${file(way)}" alt="">` : undefined)}`;
    });
    const all = [table, ...clips, ...stills].join('');
    return all && `<h1>${wide} px</h1>${all}`;
  });
  writeFileSync(join(dir, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Now and soft</title><style>
  body{font:15px/1.5 system-ui,sans-serif;margin:32px auto;max-width:1800px;padding:0 24px;background:#efeae0;color:#1d1b18}
  h1{margin:64px 0 16px}h2{font-size:18px;margin:40px 0 8px}h3{font-size:15px;margin:32px 0 8px}p{margin:8px 0}
  .pair{display:flex;gap:16px;align-items:flex-start}figure{margin:0;flex:1 1 0;min-width:0;max-width:var(--most)}
  img,video{display:block;width:100%;border-radius:6px;box-shadow:0 1px 3px #0003}figcaption{color:#6a655d;padding-top:4px}
  button{font:inherit;padding:6px 16px;border:0;border-radius:7px;background:#fffdf9;box-shadow:0 1px 2px #0003;cursor:pointer}
  table{border-collapse:collapse;margin:16px 0;font-variant-numeric:tabular-nums}
  th,td{padding:4px 14px 4px 0;text-align:right;font-weight:400}th:first-child{text-align:left}tr:first-child th{font-weight:600}
</style>${parts.join('')}<script>
  for (const button of document.querySelectorAll('button')) button.onclick = async () => {
    const both = [...button.closest('section').querySelectorAll('video')];
    for (const one of both) { one.pause(); one.playbackRate = Number(button.dataset.speed); }
    // Both stand on their first frame before either plays.
    await Promise.all(both.map((one) => new Promise((done) => {
      one.addEventListener('seeked', done, { once: true }); one.currentTime = 0; setTimeout(done, 1000); })));
    for (const one of both) one.play();
  };
</script></html>
`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const dir = resolve(process.argv[2] ?? 'feel-film');
  for (const folder of readdirSync(dir).filter((each) => each.startsWith('frames-') && existsSync(join(dir, each, 'list.txt')))) {
    const name = folder.slice('frames-'.length), wrong = makeClip(dir, name);
    console.log(wrong ? `${name}: no clip, ${wrong}` : `${name}.mp4`);
    if (wrong) process.exitCode = 1;
  }
  writeSheet(dir);
  console.log(`See ${join(dir, 'index.html')}`);
}
