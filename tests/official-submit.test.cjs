const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = readFileSync(path.join(__dirname, '../extension/official-submit.js'), 'utf8');
const title = 'มจธ.ราชบุรี-บางมด';
const due = Date.parse('2030-01-04T08:43:19+07:00');

function client(options = {}) {
  const route = { id: 'route-17', title, rounds: options.rounds || ['16:30 น.', '17:00 น.'] };
  const state = { active: false, override: options.closed ? 'CLOSE' : null };
  const badge = { textContent: 'เปิดรับจอง 08:43 น.' };
  const card = { contains: x => x === badge, querySelector: () => ({ textContent: title }) };
  const button = { disabled: true, matches: () => false, closest: () => card };
  const calls = [];
  const ticks = [];
  let now = options.now ?? due;
  class Clock extends Date { static now() { return now; } }
  const api = {
    withSuccessHandler(fn) { this.ok = fn; return this; },
    withFailureHandler(fn) { this.error = fn; return this; },
    submitBooking(data, publicToken) {
      calls.push({ data, at: now, publicToken });
      if (options.fail) this.error(new Error('unknown delivery'));
      else this.ok(options.response || { success: true });
    }
  };
  const ctx = vm.createContext({
    Date: Clock, setTimeout, clearTimeout, serverTimeOffset: options.offset ?? 0,
    google: { script: { run: api } },
    sysStatusCache: { routesData: [route], routesStatus: { [route.id]: state } },
    document: { getElementById: id => ({ btn_0: button, badge_0: badge })[id] },
    updateRealtimeStatus(serverTime) {
      ticks.push(+serverTime);
      state.active = !options.closed && +serverTime >= (options.opensAt ?? due);
      button.disabled = !state.active;
      button.textContent = state.active ? 'ลงทะเบียนจอง' : 'ปิดรับลงทะเบียน';
      badge.textContent = options.closed ? 'ปิดระบบ (บังคับ)' : state.active ? 'เปิดรับลงทะเบียน' : 'เปิดรับจอง 15:20 น.';
      if (options.slow) now += 1100;
    }
  });
  const run = vm.runInContext(code + '\nsubmitViaOfficialClient', ctx);
  const request = { when: due, deadline: due + 1000, routeId: route.id, routeTitle: title,
    tripTime: '17:00', roundValue: '17:00 น.', passenger: { name: 'ทดสอบ ระบบ', studentId: '00000000001', phone: '000000001' } };
  return { calls, ticks, submit: (edits = {}) => run({ ...request, ...edits }) };
}

test('custom second starts one ordinary student request with exact raw round and leading zeroes', async () => {
  const app = client({ now: due + 7 });
  const result = await app.submit();
  assert.equal(result.status, 'confirmed');
  assert.equal(result.submittedAt, due + 7);
  assert.deepEqual(app.ticks, [due + 7]);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].publicToken, null);
  assert.deepEqual({ ...app.calls[0].data }, {
    menu: 'route-17', userType: 'นักศึกษา', name: 'ทดสอบ ระบบ', studentId: '00000000001', phone: '000000001', round: '17:00 น.'
  });
});

test('no call before target, after its second, or when the time window passes during readiness checks', async () => {
  for (const config of [{ now: due - 1 }, { now: due + 1000 }, { slow: true }]) {
    const app = client(config);
    assert.equal((await app.submit()).ok, false);
    assert.equal(app.calls.length, 0);
  }
});

test('honours closure and the service clock, and rejects stale routes or ambiguous rounds', async () => {
  for (const [config, edits] of [
    [{ closed: true }, {}], [{ offset: -2000 }, {}],
    [{ rounds: ['17:00 น.', '17:00'] }, {}], [{}, { routeId: 'other' }], [{}, { roundValue: '16:30 น.' }]
  ]) {
    const app = client(config);
    assert.equal((await app.submit(edits)).ok, false);
    assert.equal(app.calls.length, 0);
    assert.deepEqual(app.ticks, [due + (config.offset || 0)]);
  }
});

test('service rejection and ambiguous delivery retain invocation timestamp without retry', async () => {
  for (const [config, expected] of [[{ response: { success: false } }, 'failed'], [{ fail: true }, 'unknown']]) {
    const app = client(config);
    const result = await app.submit();
    assert.equal(result.status, expected);
    assert.equal(result.submittedAt, due);
    assert.equal(app.calls.length, 1);
  }
});
