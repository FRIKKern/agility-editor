// The front before the servers of the text-owner cases. It decides how a save is answered: at once, when the case lets
// it go, with an error, never, or with a connection that breaks before or after the page was stored. No answer waits
// for a time: the case decides the order.
import { createServer, request as forward } from 'node:http';

/** `held`: until the case lets it go. `how`: '' stores the page; a number refuses it with that status; 'lost' breaks
 * the connection before the page is stored, 'stored' after it; 'never' neither stores nor answers.
 * `change` gives the answer other content than what was sent.
 * @typedef {{ held?: boolean, how?: '' | number | 'lost' | 'stored' | 'never', body?: object,
 *   change?: (answer: any) => void }} Answer */
/** @typedef {{ section: any, fields: any[], values?: any }} Content */

export const listen = (/** @type {import('node:http').Server} */ server) => new Promise((done) =>
  server.listen(0, '127.0.0.1', () => done(/** @type {any} */ (server.address()).port)));

/** The first four, and how many more. */
export const some = (/** @type {string[]} */ all) =>
  all.slice(0, 4).join(', ') + (all.length > 4 ? ` +${all.length - 4}` : '');

/** The words a save carries. @param {any} body */
const textsOf = (body) => (body.section ?? body.mutations[0].patch.set.sections[0]).blocks
  .map((/** @type {any} */ each) => each.heading ?? each.text ?? '');

/** @param {() => string} behind the address of the server behind it @param {Content} content the page it starts with
 * @param {(body: any) => void} blind makes a save forget which version it builds on */
export async function front(behind, content, blind) {
  /** @type {Answer} */ let saves = {}, loads = {};
  const isSave = (/** @type {any} */ req) => (req.method === 'PUT' && req.url === '/api/draft')
    || (req.method === 'POST' && /\/mutate\//.test(req.url));
  const isLoad = (/** @type {any} */ req) => (req.method === 'GET' && (req.url === '/api/draft'
    || /\/query\//.test(req.url))) || req.url === '/api/reset';
  let seen = 0, underway = 0, events = 0;
  /** What waits to be let go, the oldest first. @type {{ save: boolean, go: (other?: Answer) => void }[]} */
  const waiting = [];
  const letGo = (/** @type {boolean} */ save, /** @type {Answer} */ other) => {
    const at = waiting.findIndex((each) => each.save === save);
    if (at >= 0) waiting.splice(at, 1)[0].go(other);
    return at >= 0;
  };
  /** @type {{ t: number, texts: string[] }[]} */ const answered = [];
  /** @type {[string, string, string][]} */ let breaks = [];
  let blinded = false, eager = false;
  /** Files whose connection is cut, and files that are never answered. */
  /** @type {string[]} */ let gone = [];
  /** @type {string[]} */ let kept = [];
  /** What this opening of the page has not got from here: a new one begins with the page itself.
   * @type {{ waits: Set<{ url: string }>, broke: string[] }} */
  let now = { waits: new Set(), broke: [] };
  const server = createServer(async (req, res) => {
    if (req.url === '/') now = { waits: new Set(), broke: [] };
    const here = now, asks = { url: req.url };
    let why = 'the browser let go';
    const cut = (/** @type {string} */ reason) => { why = reason; req.socket.destroy(); };
    here.waits.add(asks);
    res.on('close', () => {
      here.waits.delete(asks);
      if (!res.writableFinished) here.broke.push(`${req.url} (${why})`);
    });
    if (gone.some((file) => req.url.endsWith(file))) return cut('cut by the case');
    if (kept.some((file) => req.url.endsWith(file))) return;
    const save = isSave(req), load = !save && isLoad(req), asked = save ? saves : load ? loads : {};
    let { how = '', body: refusal, change } = asked;
    // When a connection that was used before breaks, Chrome sends the request again by itself, and the page never hears
    // of it. So each has its own.
    res.shouldKeepAlive = false;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (save) {
      seen++;
      underway++;
      res.on('close', () => { underway--; });
    }
    const late = asked.held && !eager ? new Promise((/** @type {(other?: Answer) => void} */ go) => {
      const one = { save, go };
      waiting.push(one);
      res.on('close', () => { if (waiting.includes(one)) waiting.splice(waiting.indexOf(one), 1); });
    }) : undefined;
    // Only the first load waits.
    if (load) loads = {};
    if (how === 'never') return;
    // A save that is refused or lost never reaches the server. One that waits can still be answered in another way.
    if (how && how !== 'stored') ({ how = '', body: refusal, change } = await late ?? { how, body: refusal, change });
    if (how === 'lost') return void req.socket.destroy();
    if (typeof how === 'number') {
      res.writeHead(how, { 'content-type': 'application/json' });
      return void res.end(JSON.stringify(refusal ?? { error: 'No room.' }));
    }
    if (save && blinded) {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      blind(body);
      chunks.splice(0, chunks.length, Buffer.from(JSON.stringify(body)));
      delete req.headers['content-length'];
    }
    const to = new URL(behind()), headers = { ...req.headers, host: to.host };
    // A script's request, not another site's: the front is the only one who may call what stands behind it.
    delete headers.origin;
    const next = forward(new URL(req.url, to), { method: req.method, headers }, async (answer) => {
      // One that breaks halfway is cut here too. Without this the page would wait for the rest of it for ever.
      answer.on('error', (/** @type {any} */ error) => cut(`halfway, ${error.code}`));
      await late;
      if (how === 'stored') return void req.socket.destroy();
      if (save && answer.statusCode === 200)
        answered.push({ t: Date.now(), texts: textsOf(JSON.parse(Buffer.concat(chunks).toString())) });
      const broken = breaks.filter(([file]) => req.url.split('?')[0].endsWith(`/${file}`));
      if (broken.length) {
        const parts = [];
        for await (const part of answer) parts.push(part);
        let code = Buffer.concat(parts).toString();
        for (const [file, find, put] of broken) {
          if (!code.includes(find)) code = `throw new Error(${JSON.stringify(`${file} has no such line to break`)});`;
          code = code.replace(find, () => put);
        }
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        return void res.end(code);
      }
      if (change) {
        const parts = [];
        for await (const part of answer) parts.push(part);
        const body = JSON.parse(Buffer.concat(parts).toString());
        change(body);
        res.writeHead(answer.statusCode, { 'content-type': 'application/json' });
        return void res.end(JSON.stringify(body));
      }
      res.writeHead(answer.statusCode, { ...answer.headers, connection: 'close' });
      if (/\/events\?/.test(req.url)) answer.on('data', (part) => { if (/^data:/m.test(String(part))) events++; });
      answer.pipe(res);
    });
    next.on('error', (/** @type {any} */ error) => cut(`behind it, ${error.code}`));
    res.on('close', () => next.destroy());
    next.end(Buffer.concat(chunks));
  });
  const port = await listen(server);
  return {
    url: `http://127.0.0.1:${port}/`,
    /** How saves are answered from now on, and those that wait too. @param {Answer} [next] */
    answer(next = {}) { saves = next; while (letGo(true, next)); },
    /** Every save from now on waits. @param {Answer} [next] */ hold(next = {}) { saves = { ...next, held: true }; },
    /** Lets the oldest save that waits go. */ letGo: () => letGo(true, undefined),
    /** The next load waits, or a Reset. */ holdLoad() { loads = { held: true }; },
    letLoadGo: () => letGo(false, undefined),
    get loadWaits() { return waiting.some((each) => !each.save); },
    /** Nothing waits: only in the proof. */ get isEager() { return eager; },
    /** How many steps of an agent the page has been told of. */ get events() { return events; },
    /** How many saves have been sent, and how many of them have no answer yet. */
    get saves() { return seen; }, get underway() { return underway; },
    /** What each save that was answered had in it, and the words before the first. */
    answered, first: textsOf(content),
    /** For scripts/text-owner-proof.mjs: serves files of the editor's with one line changed, or lets each save be
     * written over whatever is there, or lets nothing wait.
     * `lost`: files whose connection is cut. `held`: files that never get an answer.
     * @param {{ files?: [string, string, string][], blind?: boolean, eager?: boolean, lost?: string[],
     *   held?: string[] }} how */
    broken({ files = [], blind: over = false, eager: soon = false, lost = [], held = [] }) {
      breaks = files;
      blinded = over;
      eager = soon;
      gone = lost;
      kept = held;
    },
    /** What the page has asked for and not got from here, in one line. */
    missing() {
      const waits = [...now.waits].map(({ url }) => url);
      return [waits.length && `not answered: ${some(waits)}`, now.broke.length && `broken: ${some(now.broke)}`]
        .filter(Boolean).join('; ') || 'answered all it was asked for';
    },
    close() { server.closeAllConnections(); server.close(); },
  };
}
