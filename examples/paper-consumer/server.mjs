import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { draftRoutes, draftWrite, publishRoutes, publishWrite } from '@agility/editor/barkpark';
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
  const routes = live && { ...draftRoutes(config), ...publishRoutes(config) };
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
      // Two reads, three saves, a review and a publish are passed on (docs/SDK.md, docs/PUBLISHING.md). Only draftWrite
      // and publishWrite build what is sent, so a save never changes the published page, and a publish always has a
      // review.
      const { readUrl, writeUrl, tryUrl, firstUrl, reviewUrl, publishUrl, rowsUrl } = routes;
      const allowed = { GET: [readUrl, rowsUrl], POST: [writeUrl, tryUrl, firstUrl, reviewUrl] }[req.method] ?? [];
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
        let asked;
        try { asked = JSON.parse(Buffer.concat(chunks).toString()); }
        catch { return send(400, '{}'); }
        const { patch, publish } = asked?.mutations?.[0] ?? {};
        const { confirm, review } = publish?.publishApproval ?? {};
        const one = asked?.mutations?.length === 1 && !(patch && publish);
        try {
          if (target === reviewUrl && asked?.id === id) body = publishWrite(routes, reviewUrl);
          else if (one && target === publishUrl && publish?.id === id && confirm === true)
            body = publishWrite(routes, publishUrl, publish.ifRevisionID, review);
          else if (one && patch?.set && patch.id === (target === writeUrl ? routes.draftId : id))
            body = draftWrite(routes, target, patch.ifRevisionID, patch.set);
          else return send(400, '{}');
        } catch { return send(400, '{}'); }
      }
      const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
      // A save has a key, so that Barkpark knows it again when its answer was lost (`saveKeys` in docs/SDK.md).
      const key = req.headers['idempotency-key'];
      if (target === writeUrl && /^[0-9a-f]{32}$/.test(key)) headers['Idempotency-Key'] = key;
      const result = await request(target, { method: req.method, headers, body, redirect: 'error' });
      const wait = result.headers.get('retry-after');
      const stored = result.headers.get('idempotency-committed') === 'true';
      send(result.status, await result.text(), undefined, { ...(/^\d{1,9}$/.test(wait) && { 'retry-after': wait }),
        ...(stored && { 'idempotency-committed': 'true' }) });
    } catch { send(502, '{}'); }
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 4174);
  createServer(paperHandler(process.env)).listen(port, '127.0.0.1', () => console.log('Paper on port ' + port));
}
