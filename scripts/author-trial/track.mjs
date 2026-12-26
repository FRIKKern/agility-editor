// Where Web, Email and Terminal stand in the window, for every frame the browser draws, from the first one on.
export const TRACK = `(() => {
  const log = [], start = performance.now();
  const spot = (v) => { const el = document.querySelector('ui-segmented-control-item[value=' + v + ']');
    if (!el) return null; const r = el.getBoundingClientRect();
    return r.width > 1 ? [r.left, r.top, r.width].map((n) => Math.round(n * 10) / 10) : null; };
  let last = '', frames = 0;
  const tick = () => { frames++;
    const now = { web: spot('web'), email: spot('email'), tui: spot('tui'), y: Math.round(scrollY) };
    const key = JSON.stringify(now);
    if (key !== last) { last = key; log.push({ t: Math.round(performance.now()), ...now }); }
    requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__track = { log, mark: (m) => log.push({ t: Math.round(performance.now()), mark: m }), frames: () => frames,
    shifts: [] };
  addEventListener('pointerdown', () => window.__track.mark('press'), true);
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__track.shifts.push(
    { t: Math.round(e.startTime), value: Math.round(e.value * 1000) / 1000, what: (e.sources || []).map((s) =>
      (s.node && (s.node.id || s.node.dataset && s.node.dataset.slot || s.node.localName || s.node.nodeName)) + ' '
      + Math.round(s.previousRect.y) + '>' + Math.round(s.currentRect.y)).join(', ') }); })
    .observe({ type: 'layout-shift', buffered: true }); } catch {}
})()`;

/** What was recorded, with the first paint. */
export const READ = `JSON.stringify({ log: window.__track.log, frames: window.__track.frames(),
  shifts: window.__track.shifts, now: Math.round(performance.now()),
  paint: performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]) })`;

/** Says the moves after `from` (a mark), or from the first frame it was seen. */
export function moves({ log }, from) {
  const at = from ? log.findLastIndex((e) => e.mark === from) : 0;
  const part = log.slice(Math.max(0, at)).filter((e) => e.email);
  const before = from ? log.slice(0, at).findLast((e) => e.email) : undefined;
  const all = before ? [before, ...part] : part;
  const zero = from ? log[at].t : 0;
  const steps = all.map((e) => `${e.t - zero} ms: Web ${e.web?.slice(0, 2)} Email ${e.email.slice(0, 2)} `
    + `Terminal ${e.tui?.slice(0, 2)} scroll ${e.y}`);
  const xs = all.map((e) => e.email[0]), ys = all.map((e) => e.email[1]);
  const span = (v) => v.length ? Math.round((Math.max(...v) - Math.min(...v)) * 10) / 10 : 0;
  return { steps, words: `${all.length - 1} moves, ${span(xs)} px sideways, ${span(ys)} px up or down, first `
    + `${part[0] ? part[0].t - zero : '-'} ms, last ${part.length ? part.at(-1).t - zero : '-'} ms` };
}
