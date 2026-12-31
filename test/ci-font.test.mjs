import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CI_FONT_CSS, ciFont } from '../test-support/chrome-env.mjs';

test('ciFont does nothing unless CI_FONT is 1', async () => {
  const sent = [];
  const send = async (method, params) => { sent.push([method, params]); };
  equal(await ciFont(send, {}), false);
  equal(await ciFont(send, { CI_FONT: '0' }), false);
  deepEqual(sent, []);
});

test('with CI_FONT=1 each new document gets the Verdana rule once its DOM is parsed', async () => {
  const sent = [];
  equal(await ciFont(async (method, params) => { sent.push([method, params]); }, { CI_FONT: '1' }), true);
  deepEqual(sent.map(([method]) => method), ['Page.enable', 'Page.addScriptToEvaluateOnNewDocument']);
  const [method, { source }] = sent[1];
  equal(method, 'Page.addScriptToEvaluateOnNewDocument');
  const { window } = new JSDOM('<!doctype html><p>x</p>', { runScripts: 'outside-only' });
  window.eval(source);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
  equal(window.document.head.lastElementChild?.textContent, CI_FONT_CSS);
});
