// The plain-text part of an email says what its HTML part says (mail-plain-text.js, mail-render.js), as the Email
// preview builds the HTML for a rich synthetic page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readerState } from '../model/bound-display.js';
import { renderMailPlainText } from '../ops/mail-envelope.js';
import { richLetterSection } from '../../test-support/rich-letter-page.mjs';
import { inspectSection } from './mail-preview-view.js';

test('the plain text says what the HTML says, word for word, row by row', () => {
  const { section, context, gaps } = readerState(/** @type {any} */ (richLetterSection()), []);
  const { html } = inspectSection(section, context, section.blocks, gaps);
  // Addresses in brackets, list markers and "[Image: …]" are the plain text's way of carrying a link, a list and a
  // picture; the HTML carries them in its tags.
  const words = (/** @type {string} */ value) =>
    value.replace(/\([^)]*\)/g, ' ').replace(/[\s\u2003\u2014]+/g, ' ').trim();
  const plain = renderMailPlainText(section).replace(/^ *(?:[•◦▪]|-?\d+\.) /gm, '')
    .replace(/^\[Image: (.*)\]$/gm, '$1');
  const text = /<(?:(?:h[1-6]|p|a|strong)\b[^>]*|div dir="auto")>([^<]*)<\/|alt="([^"]+)"/g;
  const shown = [...html.matchAll(text)]
    .map(([, inner, alt]) => words(inner ?? alt)).filter(Boolean);
  assert.equal(shown.join(' '), words(plain));
  assert.match(renderMailPlainText(section), /^• Seed swap on Saturday$/m, 'the plain text keeps its markers');
  assert.match(renderMailPlainText(section), /^\[Image: Our logo, redrawn\]$/m, 'and says a picture is one');
});
