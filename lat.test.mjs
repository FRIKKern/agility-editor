import { ok } from 'node:assert/strict';
import { test } from 'node:test';
import { runM1FeelProof } from '../judge/browser/m1-feel.mjs';
test('lat', { timeout: 100000 }, async () => {
  const { verdicts, trace } = await runM1FeelProof({ port: 23500 + (process.pid % 1500), plant: true });
  const moves = trace.events.filter(({ type }) => type === 'pointer-move').map((m) => m.present_frame - m.input_frame - 1);
  ok(verdicts.every(({ status }) => status === 'pass'), JSON.stringify(verdicts));
  console.log('LAT', JSON.stringify({ v: verdicts.map(({ id, status }) => id + ' ' + status).join(', '), move: moves.slice(0, 51).filter((n) => n > 0), at: moves.flatMap((n, i) => n > 0 ? [i + 1] : []), firstMove: moves[0], resize: moves.slice(51).filter((n) => n > 0) }));
});
