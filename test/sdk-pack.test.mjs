import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('a clean offline consumer installs the private tarball and uses only package specifiers', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'agility-consumer-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const npm = (dir, ...args) => execFileSync('npm', [...args, '--ignore-scripts', '--offline', '--loglevel=error'],
    { cwd: dir, encoding: 'utf8' });
  const [pack] = JSON.parse(npm(new URL('../', import.meta.url), 'pack', '--json', '--pack-destination', cwd));
  assert.equal(pack.name, '@agility/editor');
  const files = pack.files.map(file => file.path);
  for (const path of ['docs/SDK.md', 'docs/PUBLISHING.md', 'LICENSE', 'NOTICE']) assert.ok(files.includes(path), path);
  assert.deepEqual(files.filter(path => /^(judge|test|test-support|feel|fe|examples|goldens|starters)\//.test(path)
    || /\.test\.m?js$|^docs\/roadmap\.json$|^scripts\/checks\//.test(path)), []);
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
  npm(cwd, 'install', '--no-audit', '--no-fund', './' + pack.filename);
  writeFileSync(join(cwd, 'consumer.mjs'), `
    import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    import { mountAgilityEditor, portableParagraph } from '@agility/editor';
    import { barkparkDraft } from '@agility/editor/barkpark';
    import { mountBindingPanel } from '@agility/editor/fields';
    import { mountViewport } from '@agility/editor/layout';
    import { editorAssets } from '@agility/editor/server';
    globalThis.HTMLElement = class {};
    const { BpAgility } = await import('@agility/editor/element');
    for (const fn of [mountAgilityEditor, portableParagraph, barkparkDraft, mountBindingPanel, mountViewport,
      BpAgility]) assert.equal(typeof fn, 'function');
    assert.match(import.meta.resolve('@agility/editor'), /node_modules[/]@agility[/]editor[/]/);
    const css = readFileSync(new URL(import.meta.resolve('@agility/editor/css')), 'utf8');
    assert.match(css, /bp-agility/);
    const assets = editorAssets();
    const html = assets.html('<!-- barkui -->');
    const map = JSON.parse(html.match(/<script type="importmap">(.*?)<[/]script>/)[1]);
    for (const url of Object.values(map.imports)) assert.ok(assets.read(url), url);
    assert.equal(assets.read(map.imports['@agility/editor/css']).body.toString(), css);
    assert.throws(() => import.meta.resolve('@agility/editor/private'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
  `);
  execFileSync(process.execPath, ['consumer.mjs'], { cwd });
  await t.test('every import in the packed documents is there, with the names it is asked for', () => {
    writeFileSync(join(cwd, 'documents.mjs'), `
      import assert from 'node:assert/strict';
      import { readFileSync, statSync } from 'node:fs';
      import { createRequire } from 'node:module';
      import { fileURLToPath } from 'node:url';
      globalThis.HTMLElement = class {};
      const root = new URL('./node_modules/@agility/editor/', import.meta.url), found = new Set();
      for (const name of ['docs/SDK.md', 'docs/PUBLISHING.md', 'README.md']) {
        const text = readFileSync(new URL(name, root), 'utf8');
        for (const [spec] of text.matchAll(/@agility[/]editor(?:[/][a-z.-]*[a-z])?/g)) found.add(spec);
        for (const [, names, spec] of text.matchAll(/^import [{]([^}]+)[}] from '(@agility[/]editor[^']*)'/gm)) {
          const module = await import(spec);
          for (const one of names.split(',')) assert.ok(one.trim() in module, spec + ' has no ' + one.trim());
        }
      }
      const { exports } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
      assert.deepEqual([...found].sort(), Object.keys(exports).map(at => '@agility/editor' + at.slice(1)).sort());
      const styles = file => {
        for (const [, next] of readFileSync(file, 'utf8').matchAll(/^@import "([^"]+)";$/gm)) {
          const url = new URL(next, file);
          assert.ok(statSync(url).size > 0, next);
          styles(url);
        }
      };
      for (const spec of found) {
        const file = new URL(import.meta.resolve(spec));
        assert.ok(statSync(file).isFile(), spec);
        if (file.pathname.endsWith('.css')) styles(file);
      }
      const parts = new URL(import.meta.resolve('@agility/editor/parts')), from = createRequire(parts);
      const asked = [...readFileSync(parts, 'utf8').matchAll(/^import '([^']+)';$/gm)].map(([, spec]) => spec);
      assert.ok(asked.length > 0);
      // They come with this package, not from whatever the host has.
      for (const spec of asked) assert.ok(from.resolve(spec).startsWith(fileURLToPath(root)), spec);
    `);
    execFileSync(process.execPath, ['documents.mjs'], { cwd });
  });
  await t.test('standalone rich text edits and reopens without DOM, layout or drag modules', () => {
    writeFileSync(join(cwd, 'guard.mjs'), `
      const allowed = new Set(['core/rich-text-editor.js', 'history/transactions.js', 'history/labels.js',
        'history/own-read.js', 'history/select.js', 'history/select-read.js', 'model/paragraph-runs.js',
        'model/page-url.js', 'model/own-data.js', 'ops/paragraph-edit.js']);
      export function resolve(spec, context, next) {
        const result = next(spec, context);
        return result.then ? result.then(check) : check(result);
      }
      function check(result) {
        const name = result.url.split('/').slice(-2).join('/');
        if (!allowed.has(name)) throw Error('Unexpected dependency: ' + result.url);
        return result;
      }
    `);
    writeFileSync(join(cwd, 'rich.mjs'), `
      import assert from 'node:assert/strict';
      import * as hooks from 'node:module';
      if (hooks.registerHooks) hooks.registerHooks(await import('./guard.mjs'));
      else hooks.register('./guard.mjs', import.meta.url);
      const { createRichTextEditor } = await import('@agility/editor/rich-text');
      assert.equal(typeof document, 'undefined');
      const editor = createRichTextEditor();
      editor.setText('Visit harbor');
      editor.toggleItalic(6, 12);
      const italic = editor.serialize();
      const href = 'https://example.org/harbor';
      editor.setLink(6, 12, href);
      editor.setText('Visit harbour');
      const saved = JSON.parse(JSON.stringify(editor.serialize()));
      assert.deepEqual(saved.blocks[0].content, [
        { type: 'text', text: 'Visit ', marks: [] },
        { type: 'text', text: 'harbour', marks: [{ type: 'italic' }, { type: 'link', href }] },
      ]);
      assert.throws(() => editor.setLink(0, 5, 'javascript:void(0)'));
      assert.throws(() => editor.toggleItalic(0, 200), RangeError);
      assert.ok(editor.undo());
      assert.equal(editor.text, 'Visit harbor');
      assert.ok(editor.undo());
      assert.deepEqual(editor.serialize(), italic);
      assert.ok(editor.undo());
      assert.deepEqual(editor.serialize().blocks[0].content[0].marks, []);
      assert.ok(editor.undo());
      assert.equal(editor.text, '');
      assert.equal(editor.undo(), false);
      for (let i = 0; i < 4; i++) assert.ok(editor.redo());
      assert.deepEqual(editor.serialize(), saved);
      const reopened = createRichTextEditor(saved);
      assert.equal(reopened.undo(), false);
      assert.deepEqual(reopened.serialize(), saved);
      reopened.setLink(6, 13, '');
      assert.deepEqual(reopened.serialize().blocks[0].content[1].marks, [{ type: 'italic' }]);
      assert.deepEqual(editor.serialize(), saved);
    `);
    execFileSync(process.execPath, ['rich.mjs'], { cwd });
  });
});
