import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { draftRoutes, draftWrite } from '@agility/editor/barkpark';
import { editorAssets } from '@agility/editor/server';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const assets = editorAssets();
const index = assets.html(read('index.html'));
const script = read('app.js');

// Never expose the token in client configuration or forward a caller-selected URL or arbitrary mutations.
export function paperHandler(env, request = fetch) {
  const { BARKPARK_URL: origin, BARKPARK_WORKSPACE: workspace, BARKPARK_PROJECT: project,
    BARKPARK_DATASET: dataset, BARKPARK_PAGE_ID: pageId, BARKPARK_TOKEN: token } = env;
  const id = pageId?.replace(/^drafts\./, '');
  if (pageId !== undefined && !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(id))
    throw new Error('Invalid page id.');
  const config = { origin, workspace, project, dataset, id };
  const live = [...Object.values(config), token].some(Boolean);
  if (live && ![...Object.values(config), token].every(Boolean)) throw new Error('Incomplete Barkpark settings.');
  const routes = live && draftRoutes(config);
  const local = '127.0.0.1';
  return async (req, res) => {
    const send = (status, body, type = 'application/json', more = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
        ...more });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    try {
      const host = local + ':' + req.socket.localPort;
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
        return send(403, '{}');
      const path = req.url;
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (path === '/') return send(200, index, 'text/html; charset=utf-8');
        if (path === '/app.js') return send(200, script, 'text/javascript; charset=utf-8');
        if (path === '/config') {
          return send(200, JSON.stringify(live ? { workspace, project, dataset, id } : null));
        }
        const asset = assets.read(path);
        if (asset) return send(200, asset.body, asset.type);
      }
      if (!live || req.headers.authorization !== 'Bearer paper') return send(404, '{}');
      // One read and three saves are passed on (docs/SDK.md): to the draft, and the two that make a draft of a
      // published page. The last two name the published page, which only draftWrite may do.
      const { readUrl, writeUrl, tryUrl, firstUrl } = routes;
      const allowed = { GET: [readUrl], POST: [writeUrl, tryUrl, firstUrl] }[req.method] ?? [];
      const target = allowed.find(url => path === new URL(url).pathname + new URL(url).search);
      if (!target) return send(404, '{}');
      let body;
      if (req.method === 'POST') {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          if ((size += chunk.length) > 8 * 1024 * 1024) return send(413, '{}');
          chunks.push(chunk);
        }
        let mutations;
        try { mutations = JSON.parse(Buffer.concat(chunks).toString())?.mutations; }
        catch { return send(400, '{}'); }
        const patch = mutations?.[0]?.patch;
        if (mutations?.length !== 1 || !patch?.set || patch.id !== (target === writeUrl ? routes.draftId : id))
          return send(400, '{}');
        try { body = draftWrite(routes, target, patch.ifRevisionID, patch.set); }
        catch { return send(400, '{}'); }
      }
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      const result = await request(target, { method: req.method, headers, body, redirect: 'error' });
      const wait = result.headers.get('retry-after');
      send(result.status, await result.text(), undefined, /^\d{1,9}$/.test(wait) ? { 'retry-after': wait } : {});
    } catch { send(502, '{}'); }
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 4174);
  createServer(paperHandler(process.env)).listen(port, '127.0.0.1', () => console.log('Paper on port ' + port));
}
