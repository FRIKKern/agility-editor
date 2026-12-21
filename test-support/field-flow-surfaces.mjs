import assert from 'node:assert/strict';
import { renderPageShape } from '../src/canvas/page-render.js';
import { devDocument, readDraftBody } from '../scripts/lib/draft.mjs';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { readerState } from '../src/model/bound-display.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { project } from '../src/chrome/tui-project.js';

export async function verifySurfaces(page, words, link) {
  const { fields, values, sections: [source] } = page;
  const draft = readDraftBody({ section: source, fields, values }, []);
  assert.equal(draft.error, undefined);
  const local = devDocument(undefined, source);
  local.update(draft.section, draft.fields, false, draft.values);
  const reopened = await local.reader();
  assert.deepEqual(reopened.values, values);
  const web = renderPageShape(page);
  assert.equal(web.status, 200);
  const { section, context, gaps } = readerState(source, fields, values);
  assert.deepEqual(gaps, []);
  const mail = inspectSection(section, context, section.blocks, gaps);
  assert.ok(mail.html, JSON.stringify(mail.findings));
  for (const html of [web.html, renderLive(reopened, 'wide', []), mail.html]) {
    assert.equal(html.split('<em>Nytt Kort</em>').length, 3, html.slice(-1500));
    assert.equal(html.split(`href="${link}"`).length, 3);
  }
  const plain = renderMailPlainText(page);
  assert.equal(plain.split(words).length, 3, plain);
  assert.equal(plain.split(link).length, 3);
  const terminal = project(section, {}, []);
  assert.deepEqual(terminal.blocks.map(b => b.label.trim()), [words, words]);
  for (const block of terminal.blocks) assert.ok(block.detail.includes(link), JSON.stringify(block.detail));
}
