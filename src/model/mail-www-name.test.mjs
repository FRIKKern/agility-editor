// The name a link gets when its words are its address: it says where the link goes, and leaves `www.` out only for the
// host of a web address, since www.help@example.org and help@example.org are two mailboxes.
import { equal } from 'node:assert/strict';
import test from 'node:test';
import { addressLinkName, printedAddress } from './reader-words.js';

const MAIL = 'mailto:www.help@example.org';
/** @param {string} words @param {string} href @param {string} [title] */
const said = (words, href, title) => addressLinkName({ id: 'a', type: 'link', title }, words, href);

test('a mailbox that starts with www. is read out whole', () => {
  // No name of its own: the words are read out, and they are the whole address.
  equal(said('www.help@example.org', MAIL), '');
  equal(said(MAIL, MAIL), 'www.help@example.org');
  equal(said('WWW.Help@Example.org', 'MAILTO:www.help@example.org'), 'www.help@example.org');
  equal(said('www.help@example.org', MAIL, 'Help desk'), 'Help desk, www.help@example.org');
  equal(said('www.help@example.org', 'www.help@example.org', 'Help desk'), 'Help desk, www.help@example.org');
  const two = 'www.a@example.org,www.b@example.org';
  equal(said(two, 'mailto:' + two, 'Both desks'), 'Both desks, ' + two);
  // A slash may stand before the @ in a mailbox.
  const slash = 'www.a/b@example.org';
  equal(said(slash, 'mailto:' + slash, 'Help desk'), 'Help desk, ' + slash);
  equal(printedAddress(slash, 'mailto:' + slash), '');
});

test('words that are the other mailbox are read out as the mailbox the link goes to, and paper prints it', () => {
  equal(said('help@example.org', MAIL), 'www.help@example.org');
  equal(said('help@example.org', MAIL, 'Help desk'), 'Help desk, www.help@example.org');
  equal(said('www.help@example.org', MAIL, 'help@example.org'), '');
  equal(said('www.help@example.org', 'mailto:help@example.org'), 'help@example.org');
  equal(printedAddress('help@example.org', MAIL), 'www.help@example.org');
  equal(printedAddress('www.help@example.org', 'mailto:help@example.org'), 'help@example.org');
});

test('a user name that starts with www. is read out whole', () => {
  const href = 'https://www.user@example.org/';
  equal(said('www.user@example.org', href, 'Site'), 'Site, www.user@example.org');
  equal(said('user@example.org', href, 'Site'), 'Site, www.user@example.org');
  equal(printedAddress('www.user@example.org', href), '');
  equal(printedAddress('user@example.org', href), href);
});

test('a web host still loses its www., and other mail and phone links keep their names', () => {
  equal(said('WWW.Example.org', 'HTTPS://www.example.org/'), 'example.org');
  equal(said('example.org/a@b', 'https://www.example.org/a@b', 'Page'), 'Page, example.org/a@b');
  equal(said('www.example.org?to=a@b', 'https://www.example.org?to=a@b'), 'example.org?to=a@b');
  equal(said('mailto:www.example.org', 'https://example.org'), 'example.org');
  equal(said('help@example.org', 'mailto:help@example.org', 'Help desk'), 'Help desk, help@example.org');
  equal(said('+4712345678', 'tel:+4712345678', 'Call us'), 'Call us, +4712345678');
  equal(said('www.+4712345678', 'tel:+4712345678', 'Call us'), 'Call us, +4712345678');
  equal(said('Write to us', MAIL, 'Help desk'), '');
});
