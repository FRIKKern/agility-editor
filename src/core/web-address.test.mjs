// A web address typed without its start gets https://, by one rule for links and pictures, and an email address in a
// link gets mailto:. What counts as safe is the
// field's own check, unchanged: whatever comes out passes it, or is what the author typed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { renderLiveHtml } from '../../scripts/lib/live-page.mjs';
import { fieldIssue, IMAGE_URL_ERROR, LINK_START_ERROR, LINK_TYPO_ERROR, LINK_WWW_ERROR } from './block-content.js';
import { buildSurfaceExport } from './surface-export.js';
import { completeAddress } from './web-address.js';

const COMPLETED = [
  ['market.example/map', 'https://market.example/map'],
  ['www.market.example', 'https://www.market.example'],
  ['market.example', 'https://market.example'],
  ['the-old.market.example/a/b', 'https://the-old.market.example/a/b'],
  // Capital letters stay as typed.
  ['Market.Example/Map', 'https://Market.Example/Map'],
  ['WWW.market.example', 'https://WWW.market.example'],
  // A port, a query and a fragment.
  ['market.example:8080/map', 'https://market.example:8080/map'],
  ['market.example?day=2', 'https://market.example?day=2'],
  ['market.example/map?day=2&a=b@c.example#top', 'https://market.example/map?day=2&a=b@c.example#top'],
  ['market.example#top', 'https://market.example#top'],
  // International names.
  ['blåbær.example/kart', 'https://blåbær.example/kart'],
  ['例え.テスト/地図', 'https://例え.テスト/地図'],
  ['xn--blbr-roah.example', 'https://xn--blbr-roah.example'],
  // Spaces around it go, a full stop at the end stays.
  [' market.example/map ', 'https://market.example/map'],
  ['market.example/map\n', 'https://market.example/map'],
  ['market.example.', 'https://market.example.'],
  ['market.example/map.', 'https://market.example/map.'],
  // A file on a site, and a site that says www, are sites.
  ['market.example/about.html', 'https://market.example/about.html'],
  ['www.market.pdf', 'https://www.market.pdf'],
];
// Only in a link: a picture has no email address.
const MAILED = [
  ['kontakt@firma.no', 'mailto:kontakt@firma.no'],
  ['a@b.example', 'mailto:a@b.example'],
  [' kontakt@firma.no ', 'mailto:kontakt@firma.no'],
  ['kontakt@firma.no\n', 'mailto:kontakt@firma.no'],
  ['kåre@blåbær.no', 'mailto:kåre@blåbær.no'],
  ['Kari.Nordmann+kart@Post.Firma.no', 'mailto:Kari.Nordmann+kart@Post.Firma.no'],
  ['www.kari@firma.no', 'mailto:www.kari@firma.no'],
];
const LEFT = [
  '', ' ', 'map', 'about.html', 'about.html#top', 'About.HTML?a=1', 'photo.jpg', 'menu.pdf', '../x', './x',
  'a/b.example', 'a b.example', 'market.example/a b', 'a@b.example/x', 'user:pass@market.example',
  // An @ in words that could hide a password, a port, another host or another address, or that are no address at all.
  'a@b', '@b.example', 'a@', 'a@b.example:80', 'a@b.example:80@evil.example', 'a@b.example@evil.example',
  'a@b.example?cc=c@evil.example', 'a@b.example#top', 'a/b@c.example', 'a?b@c.example', 'a#b@c.example',
  'a%40evil.example@b.example', 'a%2Cc@b.example', 'a@b.example,c@evil.example', 'a@b.example;c@evil.example',
  'a&cc=c@b.example', '//a@b.example', 'a\\b@c.example', 'a b@c.example', 'a@b .example', 'a@b.example\u202e',
  'a\u200b@b.example', 'a@b.example.', 'Kari <a@b.example>', '"a"@b.example', 'a@192.168.0.1', 'pakke@1.2.3',
  'photo@2x.png',
  'www', 'www.', 'www.market',
  'javascript:alert(1)', 'JavaScript:alert(1)//market.example', 'javascript:market.example/map', 'data:text/html,x',
  'data.example:text/html,x', 'market.example:80@evil.example', 'market.example:99999/map', 'market.example:map',
  'market.example\\map', 'market.example/%0d', 'market.example/\u0001', 'market.example/\u200bmap',
  'market\u200b.example',
  'market.example/"x"', 'market.example/<x>', '//market.example', '/market.example', '#market.example',
  'https://market.example/map', 'HTTP://market.example', 'https:market.example', 'mailto:a@b.example',
  'tel:+4712345678',
  'ftp://market.example', '192.168.0.1/map', '1.5', 'v2.0', 'e.g', 'localhost:3000', '-a.example', 'a-.example',
  'a..example', '.market.example',
];

test('a web address without its start gets https:// and passes the same check as before', () => {
  for (const [typed, address] of COMPLETED) {
    assert.equal(completeAddress('href', typed), address);
    assert.equal(completeAddress('href', address), address, 'twice is once');
    assert.equal(fieldIssue('href', address), '');
  }
  assert.equal(completeAddress('src', 'market.example/shape.png'), 'https://market.example/shape.png');
});

test('an email address in a link gets mailto:, and an image address with an @ stays refused', () => {
  for (const [typed, address] of MAILED) {
    assert.equal(completeAddress('href', typed), address);
    assert.equal(completeAddress('href', address), address, 'twice is once');
    assert.equal(fieldIssue('href', address), '');
    assert.equal(completeAddress('src', typed), typed);
    assert.equal(fieldIssue('src', typed), IMAGE_URL_ERROR);
  }
});

test('anything else stays as typed, and is answered as before', () => {
  for (const key of /** @type {const} */ (['href', 'src'])) {
    for (const words of LEFT) assert.equal(completeAddress(key, words), words, `${key} ${JSON.stringify(words)}`);
  }
  for (const words of ['map', 'about.html', '../x', 'a b.example', 'user:pass@market.example',
    'javascript:alert(1)'])
    assert.equal(fieldIssue('href', words), LINK_START_ERROR, words);
  assert.equal(fieldIssue('href', '//market.example'), LINK_TYPO_ERROR);
  assert.equal(fieldIssue('href', 'www.market'), LINK_WWW_ERROR);
});

test('a page that later replaces RegExp, String or Reflect members cannot change the answer', () => {
  let got;
  const { exec } = RegExp.prototype, { trim } = String.prototype, { apply } = Reflect;
  try {
    RegExp.prototype.exec = () => null;
    String.prototype.trim = () => 'market.example';
    Object.assign(Reflect, { apply: () => true });
    got = [completeAddress('href', 'market.example/map'), completeAddress('href', 'javascript:alert(1)')];
  } finally {
    Object.assign(Reflect, { apply });
    RegExp.prototype.exec = exec;
    String.prototype.trim = trim;
  }
  assert.deepEqual(got, ['https://market.example/map', 'javascript:alert(1)']);
});

test('a long paste is answered at once', () => {
  const start = performance.now();
  const picture = `data:image/png;base64,${'A'.repeat(1e6)}`;
  for (const words of ['a'.repeat(200000), 'a.'.repeat(100000), 'a-'.repeat(100000), picture])
    assert.equal(completeAddress('src', words), words);
  assert.ok(performance.now() - start < 2000);
});

test('the live page, the email and the terminal lead to the completed address', () => {
  for (const [typed] of [...COMPLETED, ...MAILED]) {
    const href = completeAddress('href', typed), section = createM1Page();
    section.blocks.find(({ id }) => id === 'a1').href = href;
    const { email, tui } = buildSurfaceExport(section, { emailTheme: { ink: [20, 20, 20], paper: [250, 250, 250] } });
    const saved = href.replaceAll('&', '&amp;');
    assert.ok(renderLiveHtml(section).includes(`href="${saved}"`), `live ${href}`);
    assert.ok(email.html?.includes(`href="${saved}"`), `email ${href}`);
    assert.ok(tui.frame?.includes(`→ ${href} `), `terminal ${href}`);
  }
});
