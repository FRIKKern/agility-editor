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
  // Addresses in brackets are the plain text's way of carrying a link; the HTML carries them in its tags.
  const words = (/** @type {string} */ value) =>
    value.replace(/\([^)]*\)/g, ' ').replace(/[\s\u2003\u2014]+/g, ' ').trim();
  const shown = [...html.matchAll(/<(?:h[1-6]|p|a|strong)\b[^>]*>([^<]*)<\/|alt="([^"]+)"/g)]
    .map(([, inner, alt]) => words(inner ?? alt)).filter(Boolean);
  assert.equal(shown.join(' '), words(renderMailPlainText(section)));
});
