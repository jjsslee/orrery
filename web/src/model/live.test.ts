import test from 'node:test';
import assert from 'node:assert/strict';
import { startLiveRefresh } from './live';

test('every tenth minute the complete pass replaces the status tick and stopping clears all timers', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const calls: string[] = [];
  const stop = startLiveRefresh(() => calls.push('status'), () => calls.push('graph'));
  for (let i = 0; i < 10; i++) t.mock.timers.tick(120_000);
  stop();
  t.mock.timers.tick(600_000);
  assert.deepEqual(calls, ['status', 'status', 'status', 'status', 'status', 'graph', 'status', 'status', 'status', 'status', 'graph']);
});
