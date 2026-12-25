// The example article in both ways, on one page to choose from: `node examples/feel/serve.mjs [--port 4180]`. Each way
// has its own server and its own copy of the page, so what is done in one is never seen in the other.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { prove, startDevServer } from '../../scripts/dev.mjs';
import { resolveAsset } from '../../scripts/lib/barkui-serve.mjs';
import { article, PICTURE } from './article.mjs';

const HERE = import.meta.dirname;

/** The real dev server, with the article as its page. Reset gives the article back. @param {number} [port] */
export async function startFeelServer(port = 0) {
  const picture = { type: 'image/jpeg', body: await readFile(join(HERE, 'picture.jpg')) };
  return startDevServer(port, prove, (assets, path) => path === PICTURE ? picture : resolveAsset(assets, path),
    undefined, article);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const at = process.argv.indexOf('--port'), port = at < 0 ? 4180 : Number(process.argv[at + 1]);
  const [now, soft] = [await startFeelServer(port + 1), await startFeelServer(port + 2)];
  const html = (await readFile(join(HERE, 'compare.html'), 'utf8'))
    .replace('{{now}}', `${now.url}?feel=now`).replace('{{soft}}', `${soft.url}?feel=soft`);
  createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(html);
  }).listen(port, '127.0.0.1', () => {
    console.log(`Both ways:  http://127.0.0.1:${port}/\nNow alone:  ${now.url}?feel=now\nSoft alone: ${soft.url}?feel=soft`);
  });
}
