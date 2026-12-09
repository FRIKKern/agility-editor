import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, relative, resolve, sep } from 'node:path';

export { PARTS } from './barkui-parts.mjs';

export const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export const barkuiBaseCss = ['/barkui/tokens.css', '/barkui/css/base.css'];
export const mimeType = (file) => MIME[extname(file)] ?? 'application/octet-stream';
export const stylesheets = (urls) => urls.map((href) => `<link rel="stylesheet" href="${href}">`).join('\n');
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g,
  (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export function safeActionHref(href) {
  return typeof href === 'string' && !/[\s\\\p{Cc}]/u.test(href)
    && (/^(#|\/(?!\/))/.test(href) || /^https?:\/\/[^/]/i.test(href) && URL.canParse(href)) ? href : '#';
}

export function safePageUrl(value, image = false) {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (image && /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=]+$/i.test(url)) return url;
  if (!/^(?:#|\/(?!\/)|https?:\/\/)/i.test(url) || /[\\\x00-\x1f\x7f]/.test(url)) return '';
  return URL.canParse(url, 'https://example.invalid') ? url : '';
}

export function assetDocument(body, { title = 'Live page', css = '', links = stylesheets(barkuiBaseCss) } = {}) {
  return `<!doctype html>
<html lang="en" data-skin="neutral" data-color-scheme="light">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><link rel="icon" href="/favicon.svg">
${links}
${css ? `<style>\n${css}\n</style>` : ''}
</head><body>${body}</body></html>`;
}

// Give a local measurement copy the original page's asset URLs.
export function withAssetBase(html, origin) {
  return html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><base href="${origin}/">`);
}

export function injectBarkui(template, assets) {
  return template.replace('<!-- barkui -->', [
    stylesheets(assets.css),
    `<script type="importmap">${JSON.stringify(assets.importMap)}</script>`,
    '<script type="module" src="/barkui/boot.js"></script>',
  ].join('\n'));
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function findPkgRoot(file) {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    if (statSync(resolve(dir, 'package.json'), { throwIfNoEntry: false })?.isFile()) return dir;
  }
  throw new Error(`No package.json above ${file}`);
}

function browserTarget(target) {
  if (typeof target === 'string') return target;
  return target && browserTarget(target.browser ?? target.import ?? target.default);
}

/** Resolves browser entry points from the installed BarkUI part and package manifests. */
export function loadBarkuiAssets(root, parts) {
  const barkui = resolve(root, 'node_modules/@barkpark/barkui');
  const req = createRequire(resolve(barkui, 'package.json'));
  const specs = new Set(parts.flatMap((part) => readJson(resolve(barkui, 'parts', part, 'part.json')).imports));
  const mounts = new Map([['/src/', resolve(root, 'src')], ['/barkui/', barkui]]);
  const registered = new Map();
  const imports = {};
  const scopes = {};
  const packageCss = [];

  function registerPkg(dir) {
    if (registered.has(dir)) return registered.get(dir);
    const mount = `/barkui/pkg/${registered.size}/`;
    registered.set(dir, mount);
    mounts.set(mount, dir);

    const pkgFile = resolve(dir, 'package.json');
    const pkg = readJson(pkgFile);
    const toUrl = (target) => target.startsWith('./') ? mount + target.slice(2) : target;
    for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
      const entry = browserTarget(target);
      if (entry?.endsWith('.css')) packageCss.push(toUrl(entry));
      if (entry?.endsWith('.js')) {
        const specifier = subpath === '.' ? pkg.name : `${pkg.name}/${subpath.slice(2)}`;
        imports[specifier] = toUrl(entry);
      }
    }
    scopes[mount] = Object.fromEntries(Object.entries(pkg.imports ?? {}).flatMap(([name, target]) => {
      const entry = browserTarget(target);
      return entry ? [[name, toUrl(entry)]] : [];
    }));

    const localReq = createRequire(pkgFile);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) {
      registerPkg(findPkgRoot(localReq.resolve(dep)));
    }
    return mount;
  }

  for (const spec of specs) {
    const entry = req.resolve(spec);
    const dir = findPkgRoot(entry);
    const mount = registerPkg(dir);
    imports[spec] ??= mount + relative(dir, entry).split(sep).join('/');
  }

  const baseCss = [...new Set(packageCss), ...barkuiBaseCss];
  return {
    baseCss,
    css: [...baseCss, ...parts.map((part) => `/barkui/parts/${part}/part.css`)],
    importMap: { imports, scopes },
    boot: [...specs].map((spec) => `import ${JSON.stringify(spec)};`).join('\n'),
    mounts,
    favicon: resolve(root, 'favicon.svg'),
  };
}

function readAsset(base, suffix) {
  try {
    const dir = realpathSync(base);
    const file = realpathSync(resolve(dir, suffix));
    if (!file.startsWith(dir + sep) || !statSync(file).isFile()) return null;
    return { type: mimeType(file), body: readFileSync(file) };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

/** Resolves a pathname to bytes and MIME type without starting an HTTP server. */
export function resolveAsset(assets, pathname) {
  let path;
  try { path = decodeURIComponent(pathname); } catch { return null; }
  if (path.includes('\0') || path.includes('\\') || path.split('/').includes('..')) return null;
  if (path === '/barkui/boot.js') return { type: mimeType(path), body: assets.boot };
  if (path === '/favicon.svg') return readAsset(dirname(assets.favicon), 'favicon.svg');
  const mount = [...assets.mounts.keys()].reverse().find((prefix) => path.startsWith(prefix));
  return mount ? readAsset(assets.mounts.get(mount), path.slice(mount.length)) : null;
}
