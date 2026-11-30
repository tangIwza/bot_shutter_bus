const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const extension = path.join(__dirname, "../extension");
const worker = fs.readFileSync(path.join(extension, "worker.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(extension, "manifest.json")));
const origin = "https://example-dashboard.vercel.app";
const sender = { url: origin + "/", origin, frameId: 0 };
const passenger = { name: "นักศึกษา ทดสอบ", studentId: "00000000001", phone: "000000001", departure: "17:00" };
const flush = () => new Promise(resolve => setImmediate(resolve));

function simulation() {
  const events = {};
  const event = name => ({ addListener(handler) { events[name] = handler; } });
  const store = {};
  const calls = [];
  const extId = "a".repeat(32);
  const popupSender = { id: extId, url: "chrome-extension://" + extId + "/popup.html" };
  const sim = { now: Date.parse("2030-01-02T08:00:00Z"), tabCount: 0, origin, alarm: null, store, calls };
  const chrome = {
    runtime: {
      id: extId, getManifest: () => manifest, getURL: name => "chrome-extension://" + extId + "/" + name,
      onMessage: event("popup"), onMessageExternal: event("external"), onStartup: event("startup"), onInstalled: event("installed")
    },
    storage: { local: {
      async get(keys) { return structuredClone(Object.fromEntries([keys].flat().map(key => [key, store[key]]))); },
      async set(data) { Object.assign(store, structuredClone(data)); }, async setAccessLevel() {}
    } },
    alarms: {
      async get() { return sim.alarm; }, async create(name, info) { sim.alarm = { name, scheduledTime: info.when }; },
      async clear() { sim.alarm = null; }, onAlarm: event("alarm")
    },
    tabs: {
      async query() { return [{ id: 9, url: sim.origin + "/" }]; }, async update(id, data) { sim.updated = data.url; },
      async create({ url, active }) {
        assert.equal(active, false);
        sim.bookingUrl = url;
        sim.tabCount++;
        return { id: 10 };
      },
      async get() { return { url: sim.topUrl || sim.bookingUrl, active: Boolean(sim.active), pendingUrl: sim.pendingUrl }; },
      async remove(id) { sim.removed = id; },
      async sendMessage(tabId, message, { documentId }) {
        assert.equal(message.type, "SHUTTLE_PROBE");
        assert.deepEqual(Object.keys(message).sort(), ["tripTime", "type"]);
        calls.push({ tabId, message: structuredClone(message), documentId, at: sim.now });
        return { target: documentId === "booking", route: {
          id: "bangmod-route", title: "มจธ.ราชบุรี-บางมด", gate: sim.gate || "open",
          round: "17:00", roundLabel: "17:00 น."
        } };
      }
    },
    webNavigation: { async getAllFrames() { return [
      { frameId: 0, parentFrameId: -1, documentId: "main", url: sim.topUrl || sim.bookingUrl },
      { frameId: 1, parentFrameId: 0, documentId: "booking", url: "https://n-test-script.googleusercontent.com/userCodeAppPanel" },
      { frameId: 2, parentFrameId: 0, documentId: "unrelated", url: "https://other.googleusercontent.com/" }
    ]; } },
    scripting: { async executeScript({ target, world, args, files, func, injectImmediately }) {
      const documentId = target.documentIds[0];
      assert.notEqual(documentId, "unrelated");
      if (world !== "MAIN") {
        assert.equal(files[0], "content.js");
        assert.equal(args, undefined);
        return [];
      }
      assert.equal(documentId, "booking");
      assert.equal(injectImmediately, true);
      assert.equal(func.name, "submitViaOfficialClient");
      calls.push({ main: true, message: structuredClone(args[0]), documentId, at: sim.now });
      const result = sim.hold ? await new Promise(resolve => { sim.reply = resolve; }) :
        sim.response || { ok: true, status: "confirmed", submittedAt: sim.now };
      return [{ documentId: sim.responseDocument || documentId, result }];
    } }
  };
  let timers = new Map(), serial = 0;
  function timeout(fn, ms) { timers.set(++serial, { at: sim.now + ms, fn }); return serial; }
  class TestDate extends Date { static now() { return sim.now; } }
  sim.restart = async () => {
    timers = new Map();
    vm.runInNewContext(worker, {
      chrome, Date: TestDate, URL, crypto: webcrypto, setTimeout: timeout, clearTimeout: id => timers.delete(id),
      importScripts: name => assert.equal(name, "official-submit.js"), async submitViaOfficialClient() {}
    });
    await flush();
  };
  sim.advance = async time => {
    sim.now = time;
    for (const [id, timer] of [...timers]) {
      if (timers.has(id) && timer.at <= sim.now) { timers.delete(id); timer.fn(); }
    }
    await flush();
  };
  sim.call = (message, source = sender) => new Promise(resolve => events.external(message, source, resolve));
  sim.internal = (message, source) => new Promise(resolve => events.popup(message, source, resolve));
  sim.pair = () => sim.internal({ type: "pair", tabId: 9, origin: sim.origin }, popupSender);
  sim.schedule = (changes = {}) => sim.call({
    type: "scheduleDirect", action: "submitDirect", when: new Date(sim.now + 120_000).toISOString(), passenger, ...changes
  });
  sim.fire = () => events.alarm({ name: "shuttle-scheduled-fill" });
  sim.submits = () => calls.filter(call => call.main);
  sim.setup = async () => { await sim.restart(); await sim.pair(); };
  sim.arm = async () => {
    const { state } = await sim.schedule();
    const due = Date.parse(state.job.when);
    await sim.advance(due - 60_000);
    return due;
  };
  return sim;
}

test("only a paired top-level site can authorize a v3 submission", async () => {
  const s = simulation();
  await s.restart();
  assert.equal((await s.schedule()).ok, false);
  await s.pair();
  assert.equal((await s.call({ type: "status" })).protocolVersion, 3);
  assert.equal((await s.call({ type: "status" }, { ...sender, frameId: 1 })).ok, false);
  assert.equal((await s.call({ type: "status" }, { ...sender, url: "https://other.vercel.app" })).ok, false);
  assert.equal((await s.schedule({ type: "schedule" })).ok, false);
  assert.equal((await s.schedule({ type: "scheduleSubmit", action: "submit" })).ok, false);
  assert.equal((await s.schedule({ action: "fill" })).ok, false);
  assert.equal((await s.schedule({ passenger: { ...passenger, name: "English name" } })).ok, false);
  assert.equal((await s.schedule({ passenger: { ...passenger, phone: "123" } })).ok, false);
  assert.equal((await s.schedule({ passenger: { ...passenger, studentId: 12 } })).ok, false);
  assert.equal((await s.schedule({ when: new Date(s.now + 120_555).toISOString() })).ok, false);
  const results = await Promise.all([s.schedule(), s.schedule()]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.ok(!JSON.stringify(results).includes(passenger.phone));
});

test("prepare sixty seconds early, dispatch once in the selected second, persist receipt", async () => {
  const s = simulation();
  await s.setup();
  const due = await s.arm();
  assert.equal(s.store.job.status, "ready");
  assert.equal(s.tabCount, 1);
  assert.equal(s.calls[0].at, due - 60_000);
  await s.advance(due - 1);
  assert.equal(s.submits().length, 0);
  assert.ok(!JSON.stringify(s.calls).includes(passenger.name));
  assert.ok(!JSON.stringify(s.calls).includes(passenger.studentId));
  assert.ok(!JSON.stringify(s.calls).includes(passenger.phone));
  await s.advance(due);
  s.fire(); s.fire();
  await flush();
  assert.equal(s.submits().length, 1);
  assert.equal(s.submits()[0].at, due);
  assert.equal(s.submits()[0].documentId, "booking");
  assert.equal(s.submits()[0].message.roundValue, "17:00 น.");
  assert.equal(s.submits()[0].message.routeId, "bangmod-route");
  assert.equal(s.submits()[0].message.passenger.phone, passenger.phone);
  assert.equal(s.store.last.status, "confirmed");
  assert.equal(s.store.last.protocolVersion, 3);
  assert.equal(s.removed, 10);
  assert.equal(s.store.last.dispatchedAt, new Date(due).toISOString());
  assert.equal(s.store.last.submittedAt, new Date(due).toISOString());
  assert.ok(!JSON.stringify(s.store).includes(passenger.name));
});

test("cancel works after preparation and a stale cancellation cannot cancel another job", async () => {
  const s = simulation(); await s.setup();
  const due = await s.arm();
  assert.equal((await s.call({ type: "cancel", id: "old" })).ok, false);
  assert.equal((await s.call({ type: "cancel", id: s.store.job.id })).state.last.status, "cancelled");
  await s.advance(due);
  s.fire(); await flush();
  assert.equal(s.submits().length, 0);
  assert.equal(s.store.job, null);
  assert.equal(s.removed, 10);
});

test("missed second and v1 jobs never dispatch", async () => {
  const s = simulation(); await s.setup();
  const due = await s.arm();
  await s.advance(due + 1000);
  assert.equal(s.store.last.status, "missed");
  assert.equal(s.submits().length, 0);
  s.store.job = { id: "legacy", passenger, when: new Date(due + 120_000).toISOString(), status: "scheduled" };
  await s.restart();
  assert.equal(s.store.job, null);
  assert.equal(s.store.last.status, "cancelled");
  s.store.job = { id: "v2-live", passenger, action: "submit", when: new Date(due).toISOString(), status: "submitting" };
  await s.restart();
  assert.equal(s.store.last.status, "unknown");
  assert.equal(s.store.last.protocolVersion, undefined);
  assert.equal(s.submits().length, 0);
});

test("restores pending alarms and prepared tabs; never replays a claimed submission", async () => {
  const s = simulation(); await s.setup();
  const { state } = await s.schedule();
  const due = Date.parse(state.job.when);
  s.alarm = null;
  await s.restart();
  assert.equal(s.alarm.scheduledTime, due - 60_000);
  await s.advance(due - 60_000);
  await s.restart();
  assert.equal(s.tabCount, 1);
  s.hold = true;
  await s.advance(due + 220);
  assert.equal(s.store.job.status, "submitting");
  await s.restart();
  s.fire(); await flush();
  assert.equal(s.submits().length, 1);
  assert.equal(s.store.last.status, "unknown");
});

test("waits for official callback after target second and ignores legacy content messages", async () => {
  const s = simulation(); await s.setup();
  const due = await s.arm();
  s.hold = true;
  await s.advance(due + 50);
  const job = s.store.job;
  const event = { type: "SHUTTLE_SUBMITTED", jobId: job.id, submittedAt: due + 70 };
  const source = { id: "a".repeat(32), tab: { id: job.tabId }, documentId: job.documentId };
  assert.equal((await s.internal(event, { ...source, documentId: "wrong" })).ok, false);
  assert.equal((await s.internal(event, source)).ok, false);
  await s.advance(due + 6000);
  assert.equal(s.store.job.status, "submitting");
  s.reply({ ok: false, status: "failed", submittedAt: due + 70, message: "ไม่รับรายการ" });
  await flush();
  assert.equal(s.store.last.status, "failed");
  assert.equal(s.store.last.submittedAt, new Date(due + 70).toISOString());
});

test("announced opening can be prepared and an unverified timestamp remains unknown", async () => {
  const s = simulation(); await s.setup();
  s.gate = "scheduled";
  const due = await s.arm();
  assert.equal(s.store.job.status, "ready");
  s.response = { ok: true, status: "confirmed" };
  await s.advance(due);
  assert.equal(s.submits().length, 1);
  assert.equal(s.store.last.status, "unknown");
  assert.equal(s.removed, undefined);
});

test("only the exact deployment including its account-index alias is eligible", async () => {
  const s = simulation(); await s.setup();
  s.topUrl = "https://script.google.com/macros/u/2/s/DIFFERENT/exec";
  const due = await s.arm();
  await s.advance(due - 5000);
  assert.equal(s.calls.length, 0);
  s.topUrl = s.bookingUrl.replace("/macros/s/", "/macros/u/2/s/") + "?authuser=2";
  await s.advance(due - 4000);
  assert.equal(s.store.job.status, "ready");
  await s.advance(due); assert.equal(s.store.last.status, "confirmed");
});

test("closed or unavailable public routes receive no passenger data", async () => {
  for (const gate of ["closed", "unavailable"]) {
    const s = simulation(); await s.setup();
    s.gate = gate;
    const due = await s.arm();
    assert.equal(s.store.job.status, "preparing");
    await s.advance(due);
    await s.advance(due + 1000);
    assert.equal(s.submits().length, 0);
    assert.equal(s.store.last.status, "missed");
  }
});

test("cleanup preserves an active tab or one now navigating elsewhere", async () => {
  for (const change of [{ active: true }, { pendingUrl: "https://example.org" }]) {
    const s = simulation(); await s.setup();
    const due = await s.arm();
    Object.assign(s, change);
    await s.advance(due);
    assert.equal(s.store.last.status, "confirmed");
    assert.equal(s.removed, undefined);
  }
});

test("a callback from a different document or before dispatch cannot confirm a request", async () => {
  for (const wrongDocument of [true, false]) {
    const s = simulation(); await s.setup();
    const due = await s.arm();
    if (wrongDocument) s.responseDocument = "wrong";
    else s.response = { ok: true, status: "confirmed", submittedAt: due + 1 };
    await s.advance(due + 500);
    assert.equal(s.store.last.status, "unknown");
    assert.equal(s.store.last.submittedAt, null);
    assert.equal(s.submits().length, 1);
  }
});
