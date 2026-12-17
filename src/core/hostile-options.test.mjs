// gateProposal, admitComposition and routeSite answer, never throw, whatever their options are: null reads as no
// options, and a proxy whose traps throw or a revoked proxy is a refusal or reads as unset. A path that is not a
// string is missing under a mount too. A value thrown while reading options is never asked what it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { propose } from '../../test/agent-briefs.mjs';
import { createM1Page } from '../model/m1-page.js';
import { gateProposal } from './agent-proposal.js';
import { admitComposition } from './composition-admission.js';
import { routeSite } from './site-route.js';

const trap = () => { throw new Error('trap'); };
const hostile = () => new Proxy({}, { get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap,
  getPrototypeOf: trap });
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
const getter = (key) => Object.defineProperty({}, key, { enumerable: true, get: trap });

const patch = () => propose({ op: 'patch-block', id: 'p1', set: { text: 'Hello' } });
const composition = () => ({ id: 'pair', title: 'Pair', members: [
  { key: 'body', block: { type: 'paragraph', text: 'Words.' }, wide: [1, 1, 2, 13] }] });
const section = (id) => ({
  type: 'section', id, blocks: [{ type: 'paragraph', id: `${id}-text`, text: id }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 4, ref: true, places: { [`${id}-text`]: { area: [1, 1, 2, 5] } } } }, relations: [] },
});
const site = () => ({ type: 'site', id: 'site', baseUrl: 'https://example.test',
  pages: [{ id: 'home', path: '/', title: 'Home', sections: [section('home')] },
    { id: 'soon', path: '/soon', title: 'Soon', draft: true }],
  redirects: [{ from: '/home', to: '/', status: 301 }] });

test('gateProposal reads null options as none and refuses options it cannot read', () => {
  assert.equal(gateProposal(createM1Page(), patch(), null).ok, true);
  for (const options of [hostile(), revoked(), getter('rev')]) {
    const gate = gateProposal(createM1Page(), patch(), /** @type {any} */ (options));
    assert.equal(gate.ok, false);
    assert.deepEqual(!gate.ok && gate.reason === 'invalid-proposal' && gate.findings.map(({ path }) => path),
      ['options']);
  }
  const stale = gateProposal(createM1Page(), { ...patch(), ifRev: 'r1' }, { rev: 'r2' });
  assert.deepEqual(stale, { ok: false, reason: 'stale-revision' });
});

test('admitComposition reads null options as none and refuses options it cannot read', () => {
  assert.equal(admitComposition(composition(), null).ok, true);
  for (const options of [hostile(), revoked(), getter('taken'), { taken: hostile() }]) {
    const admission = admitComposition(composition(), /** @type {any} */ (options));
    assert.equal(admission.ok, false);
    assert.equal(!admission.ok && admission.findings[0].code, 'data');
  }
  assert.equal(admitComposition(composition(), { taken: ['pair'] }).ok, false);
});

test('a revoked or hostile proxy thrown while reading options is a data refusal, never asked what it is', () => {
  for (const make of [revoked, hostile]) {
    const thrown = () => { throw make(); };
    const gates = [{ get rev() { return thrown(); } }, { step: thrown }, { get step() { return thrown(); } }];
    for (const options of gates) {
      const gate = gateProposal(createM1Page(), patch(), /** @type {any} */ (options));
      assert.equal(gate.ok, false);
      assert.equal(!gate.ok && gate.reason === 'invalid-proposal' && gate.findings[0].code, 'data');
    }
    const iterator = { next: thrown };
    const admissions = [{ get taken() { return thrown(); } }, { taken: { [Symbol.iterator]: thrown } },
      { taken: { [Symbol.iterator]: () => iterator } }];
    for (const options of admissions) {
      const admission = admitComposition(composition(), /** @type {any} */ (options));
      assert.equal(admission.ok, false);
      assert.equal(!admission.ok && admission.findings[0].code, 'data');
    }
  }
});

test('routeSite reads options that are not plain data as none, and never throws on a path', () => {
  const home = JSON.stringify(routeSite(site(), '/'));
  assert.equal(JSON.parse(home).kind, 'page');
  for (const options of [null, hostile(), revoked(), getter('mount'), { mount: null }, { mount: Symbol('m') }]) {
    assert.equal(JSON.stringify(routeSite(site(), '/', options)), home);
  }
  for (const path of [null, 7, {}, ['/site']]) {
    assert.deepEqual(routeSite(site(), path, { mount: '/site' }), { kind: 'missing', status: 404 });
  }
  assert.deepEqual(routeSite(site(), '/site/home', { mount: '/site' }),
    { kind: 'redirect', status: 301, location: '/site/' });
  assert.equal(routeSite(site(), '/soon', getter('drafts')).kind, 'missing');
  assert.equal(routeSite(site(), '/soon', { drafts: true }).kind, 'page');
});
