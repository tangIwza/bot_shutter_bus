import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extensionId, scheduleFromState, sendCommand } from '../src/controller.js';

test('dashboard messages address the unpacked extension produced by the build', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  const digest = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex');
  const manifestId = [...digest.slice(0, 32)].map(ch => String.fromCharCode(97 + parseInt(ch, 16))).join('');
  assert.equal(extensionId, manifestId);
  const state = { job: null, last: null };
  globalThis.window = { chrome: { runtime: { sendMessage(id, message, respond) {
    assert.equal(id, manifestId);
    assert.deepEqual(message, { type: 'status' });
    respond({ ok: true, protocolVersion: 3, state });
  } } } };
  try { assert.deepEqual(await sendCommand({ type: 'status' }), state); }
  finally { delete globalThis.window; }
});

test('a pending job takes precedence over the previous outcome and retains Bangkok seconds', () => {
  const job = { id: 'pending', when: '2030-01-04T12:31:53+07:00', departure: '17:00', status: 'ready' };
  const last = { action: 'submitDirect', when: '2029-12-28T05:00:00Z', submittedAt: '2029-12-28T05:00:00.041Z', departure: '16:30', status: 'confirmed' };
  const schedule = scheduleFromState({ job, last });
  assert.equal(schedule.runAt, Date.UTC(2030, 0, 4, 5, 31, 53));
  assert.equal(schedule.status, 'ready');
  assert.equal(schedule.tripTime, '17:00');
  assert.equal(scheduleFromState({ last }).status, 'submitted');
  assert.equal(scheduleFromState({ last }).submittedAt, Date.parse(last.when) + 41);
  assert.equal(scheduleFromState({ last: { ...last, action: 'submit' } }).submittedAt, undefined);
  assert.equal(scheduleFromState({}), null);
});

test('a v1 handshake is identified before the user can arm an automatic booking', async () => {
  globalThis.window = { chrome: { runtime: { sendMessage(id, command, respond) {
    respond({ ok: true, state: { job: null, last: null } });
  } } } };
  try { await assert.rejects(sendCommand({ type: 'status' }), { code: 'EXTENSION_VERSION' }); }
  finally { delete globalThis.window; }
});
