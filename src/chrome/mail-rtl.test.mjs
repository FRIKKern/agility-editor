import { deepEqual, equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { preheaderHtml } from '../ops/mail-inbox-copy.js';
import { renderMailHtml, validateMailHtml } from '../ops/mail-render.js';
import { sanitizeMailMarkup } from '../ops/mail-sanitize.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('Email keeps each text line’s direction through validation and sanitizing', () => {
  const mail = preheaderHtml('جولات الربيع', 2) + renderMailHtml([
    { id: 'title', type: 'heading', content: { heading: 'جولات الربيع', level: 1 } },
    { id: 'note', type: 'callout', content: { title: 'Spring tours', text: 'تبدأ الجولة في Spring.' } },
    { id: 'steps', type: 'list', content: { items: ['أحضر خريطة.', 'Bring water.'] } },
    { id: 'link', type: 'action', content: { label: 'מידע נוסף.', href: 'https://example.test/spring' } },
  ]);
  ok(validateMailHtml(mail).ok);
  const { document } = new JSDOM(sanitizeMailMarkup(mail).html).window;
  deepEqual([...document.querySelectorAll('body > div, h1, p, li > div, a')].map((el) => [el.dir, el.textContent]), [
    ['auto', 'جولات الربيع\u200c\u00a0\u200c\u00a0'], ['auto', 'جولات الربيع'], ['auto', 'Spring tours'],
    ['auto', 'تبدأ الجولة في Spring.'], ['auto', 'أحضر خريطة.'], ['auto', 'Bring water.'], ['auto', 'מידע נוסף.'],
  ]);
  equal(document.querySelectorAll('table[dir], ul[dir], li[dir]').length, 0);
  equal(validateMailHtml(mail.replace('dir="auto">جولات الربيع</h1>', 'dir="invalid">جولات الربيع</h1>')).ok, false);
  const legacy = mail.replace(/<div dir="auto">([^<]*)<\/div>/g, '$1').replaceAll(' dir="auto"', '');
  ok(validateMailHtml(legacy).ok);
});
