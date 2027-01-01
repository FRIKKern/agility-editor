// Measures where a test file's time goes. For one draft run only, never merged: loaded into each test process with
// NODE_OPTIONS=--import. It changes no wait and no answer; it only adds up what passes by.
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';

/** Another socket than Chrome's may say anything. */
const read = (data) => { try { return JSON.parse(String(data)) ?? {}; } catch { return {}; } };
const out = process.env.CI_MEASURE_OUT, file = process.argv[1] ?? '';
if (out && /\.test\.mjs$/.test(file)) {
  const sum = { file, fixed: 0, fixedN: 0, poll: 0, pages: 0, load: 0, ready: 0, evals: 0, evalsN: 0, shots: 0,
    shotsN: 0, input: 0, inputN: 0 };
  const pause = timers.setTimeout;
  timers.setTimeout = (ms, ...rest) => {
    if (ms >= 100) { sum.fixed += ms; sum.fixedN++; } else sum.poll += ms ?? 0;
    return pause(ms, ...rest);
  };
  syncBuiltinESMExports();
  const Real = globalThis.WebSocket;
  globalThis.WebSocket = class extends Real {
    #sent = new Map();
    #page = null;
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({ data }) => {
        const message = read(data), now = performance.now();
        if (message.method === 'Page.loadEventFired' && this.#page && !this.#page.loaded) {
          this.#page.loaded = true;
          sum.load += now - this.#page.at;
        }
        const sent = message.id && this.#sent.get(message.id);
        if (!sent) return;
        this.#sent.delete(message.id);
        const took = now - sent.at;
        if (this.#page?.loaded && sent.method === 'Runtime.evaluate' && sent.at > this.#page.at
          && message.result?.result?.value === true) {
          sum.ready += now - this.#page.at;
          this.#page = null;
        } else if (sent.method === 'Runtime.evaluate' && !this.#page) { sum.evals += took; sum.evalsN++; }
        if (sent.method === 'Page.captureScreenshot') { sum.shots += took; sum.shotsN++; }
        if (sent.method.startsWith('Input.')) { sum.input += took; sum.inputN++; }
      });
    }

    send(data) {
      const { id, method = '', params } = read(data), at = performance.now();
      if (id) this.#sent.set(id, { method, at });
      if (method === 'Page.reload' || (method === 'Page.navigate' && /^http/.test(params?.url))) {
        this.#page = { at, loaded: false };
        sum.pages++;
      }
      super.send(data);
    }
  };
  process.on('exit', () => {
    const { user, system } = process.cpuUsage();
    appendFileSync(out, `${JSON.stringify({ ...sum, cpu: (user + system) / 1000, life: performance.now() })}\n`);
  });
}
