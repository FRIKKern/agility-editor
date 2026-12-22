// A stopwatch in the page: from a key to the picture that shows it, and from a save's start to its answer.
export const METER = `(() => {
  const m = window.__meter = { keys: [], saves: [], long: [] };
  addEventListener('keydown', () => { const t = performance.now();
    requestAnimationFrame(() => { const c = new MessageChannel();
      c.port1.onmessage = () => m.keys.push(performance.now() - t); c.port2.postMessage(0); }); }, true);
  const real = window.fetch;
  window.fetch = async (...args) => { const how = (args[1]?.method ?? 'GET').toUpperCase();
    if (how === 'GET') return real(...args);
    const save = { how, at: performance.now(), size: args[1]?.body?.length ?? 0 };
    m.saves.push(save);
    try { const r = await real(...args); save.ms = performance.now() - save.at; save.status = r.status; return r; }
    catch (e) { save.ms = performance.now() - save.at; save.status = 'failed'; throw e; } };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push(e.duration); })
    .observe({ type: 'longtask', buffered: true }); } catch {}
})()`;

/** Reads the stopwatch and starts it again. */
export async function lap(me, what) {
  const { keys, saves, long, blocks, y } = JSON.parse(await me.evaluate(`(() => { const m = window.__meter;
    const all = JSON.stringify({ ...m, y: Math.round(scrollY), blocks: document.querySelectorAll(
      '[data-slot=agility-canvas] [data-block-id]').length });
    m.keys.length = m.saves.length = m.long.length = 0; return all; })()`));
  const at = (list, p) => list.length ? Math.round([...list].sort((a, b) => a - b)[
    Math.min(list.length - 1, Math.floor(list.length * p))]) : '-';
  const ms = saves.map((s) => s.ms).filter((n) => n !== undefined);
  await me.log(`TIME ${what}: ${blocks} blocks, ${keys.length} keys: half under ${at(keys, .5)} ms, 95 of 100 under `
    + `${at(keys, .95)} ms, worst ${at(keys, 1)} ms. ${saves.length} saves: middle ${at(ms, .5)} ms, worst `
    + `${at(ms, 1)} ms, ${saves.at(-1)?.size ?? 0} characters, answers `
    + `${[...new Set(saves.map((s) => s.status))].join(',') || 'none'}. Busy over 50 ms: ${long.length} times, worst `
    + `${at(long, 1)} ms. Scrolled to ${y}`);
}
