const BOOKING_URL = "https://script.google.com/macros/s/AKfycbwwLb0QhB1jLR63hIjzt6muQyBqPhb7cHyldVWX9dBSWCE699L-NHA4UyhBZcLeWxOTGQ/exec";
importScripts("official-submit.js");
const ROUTE = "มจธ.ราชบุรี-บางมด";
const ALARM = "shuttle-scheduled-fill";
const PREPARE_LEAD = 60_000;
const SEND_WINDOW = 1_000;
const RESULT_WAIT = 35_000;

// Serialise storage changes, including events delivered together after sleep.
let queue = Promise.resolve();
let session = null;
let timer = null;
let timerAt = null;
function ordered(operation) {
  const result = queue.then(operation);
  queue = result.catch(() => {});
  return result;
}

function publicState({ job, last }) {
  return {
    job: job ? {
      id: job.id, when: job.when, action: job.action, status: job.status, departure: job.passenger.departure,
      dispatchedAt: job.dispatchedAt || null, submittedAt: job.submittedAt || null
    } : null,
    last: last || null
  };
}

function validatedJob(message) {
  const name = message.passenger?.name?.trim?.();
  const { studentId, phone, departure } = message.passenger || {};
  const digits = (value, regex) => typeof value === "string" && regex.test(value);
  if (typeof name !== "string" || !/^[ก-๙\s]+$/u.test(name)) throw new Error("กรุณาระบุชื่อ-นามสกุลเป็นภาษาไทย");
  if (!digits(studentId, /^\d{11}$/)) throw new Error("รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก");
  if (!digits(phone, /^\d{9,10}$/)) throw new Error("เบอร์โทรศัพท์ต้องเป็นตัวเลข 9 ถึง 10 หลัก");
  if (!digits(departure, /^(?:[01]\d|2[0-3]):[0-5]\d$/)) throw new Error("กรุณาระบุเวลารอบรถให้ถูกต้อง");
  const instant = Date.parse(message.when);
  if (typeof message.when !== "string" || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(message.when) ||
      !Number.isFinite(instant) || instant % 1000 !== 0 || instant <= Date.now()) {
    throw new Error("กรุณาเลือกวันและเวลาที่อยู่ในอนาคต");
  }
  return {
    id: crypto.randomUUID(), when: new Date(instant).toISOString(), status: "scheduled", action: "submitDirect",
    passenger: { name, studentId, phone, departure }
  };
}

function outcome(job, status, message) {
  return {
    ...(job.action === "submitDirect" ? { protocolVersion: 3, action: "submitDirect" } : {}),
    when: job.when, departure: job.passenger.departure, finishedAt: new Date().toISOString(),
    dispatchedAt: job.dispatchedAt || null, submittedAt: job.submittedAt || null, status, message
  };
}

async function finish(job, status, message) {
  if (session?.id === job.id) session = null;
  clearTimeout(timer);
  timerAt = null;
  const last = outcome(job, status, message);
  // Remove passenger details in the same update that records the outcome.
  await chrome.storage.local.set({ job: null, last });
  await chrome.alarms.clear(ALARM);
  if (job.action === "submitDirect" && status !== "unknown") await closeBackgroundTab(job);
  return { job: null, last };
}

function frameIsEligible(frame, frames) {
  if (frame.frameId === 0) return true;
  const parent = frames.find(item => item.frameId === frame.parentFrameId);
  if (!parent || !frameIsEligible(parent, frames)) return false;
  if (frame.url === "about:blank" || frame.url === "about:srcdoc") return true;
  try {
    const url = new URL(frame.url);
    return url.protocol === "https:" && (
      url.hostname === "script.google.com" || /(?:^|[.-])script\.googleusercontent\.com$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}

function isBookingDocument(value) {
  try {
    const url = new URL(value);
    // Google can include the current account index in a signed-in deployment URL.
    return url.origin + url.pathname.replace(/^\/macros\/u\/\d+\//, "/macros/") === BOOKING_URL;
  } catch {
    return false;
  }
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function closeBackgroundTab({ tabId, topDocumentId }) {
  if (!tabId || !topDocumentId) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.active || !isBookingDocument(tab.url) || (tab.pendingUrl && !isBookingDocument(tab.pendingUrl))) return;
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    const top = frames?.find(frame => frame.frameId === 0);
    if (top?.documentId === topDocumentId && isBookingDocument(top.url)) await chrome.tabs.remove(tabId);
  } catch {
    // The background tab may already be closed or navigated by its owner.
  }
}

async function probe(tabId, frame, injected, tripTime) {
  const documentId = frame.documentId;
  if (!documentId) return null;
  try {
    if (!injected.has(documentId)) {
      await chrome.scripting.executeScript({
        target: { tabId, documentIds: [documentId] }, files: ["content.js"], injectImmediately: true
      });
      injected.add(documentId);
    }
    const response = await chrome.tabs.sendMessage(tabId, { type: "SHUTTLE_PROBE", tripTime }, { documentId });
    const route = response?.route;
    if (!response?.target || route?.title !== ROUTE || typeof route.id !== "string" || !route.id) return null;
    return { documentId, route };
  } catch {
    // A frame can disappear while Apps Script is constructing the page.
    return null;
  }
}

async function locate(run, tripTime) {
  const frames = await chrome.webNavigation.getAllFrames({ tabId: run.tabId });
  if (!frames) throw new Error("แท็บจองรถถูกปิดแล้ว");
  const top = frames.find(frame => frame.frameId === 0);
  if (!isBookingDocument(top?.url)) return null;
  const allowed = frames.filter(frame => frameIsEligible(frame, frames));
  const matches = (await Promise.all(allowed.map(frame => probe(run.tabId, frame, run.injected, tripTime)))).filter(Boolean);
  if (matches.length > 1) throw new Error("พบแบบฟอร์มเส้นทางเดียวกันหลายรายการ");
  return { topDocumentId: top.documentId, match: matches[0] || null };
}

function localPayload(job) {
  const when = Date.parse(job.when);
  const { name, studentId, phone, departure } = job.passenger;
  return { jobId: job.id, when, deadline: when + SEND_WINDOW, routeTitle: ROUTE,
    passenger: { name, studentId, phone }, tripTime: departure };
}

function changePreparation(run, mutate) {
  return ordered(async () => {
    const { job } = await chrome.storage.local.get("job");
    if (session !== run || !job || job.id !== run.id || job.status === "submitting") return;
    mutate(job);
    await chrome.storage.local.set({ job });
  });
}

async function prepare(run, job) {
  const end = run.payload.deadline;
  if (!run.tabId) {
    const tab = await chrome.tabs.create({ url: BOOKING_URL, active: false });
    if (session !== run) {
      // If the job was cancelled during creation, only close an untouched new tab.
      const frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id }).catch(() => null);
      const top = frames?.find(item => item.frameId === 0 && isBookingDocument(item.url));
      await closeBackgroundTab({ tabId: tab.id, topDocumentId: top?.documentId });
      return;
    }
    run.tabId = tab.id;
    await changePreparation(run, current => { current.tabId = tab.id; });
  }
  while (session === run && !run.claimed && Date.now() < end) {
    const observation = await locate(run, job.passenger.departure);
    if (session !== run || run.claimed) return;
    const { match, topDocumentId } = observation || {};
    const route = match?.route;
    const ready = Boolean(route && (route.gate === "open" || route.gate === "scheduled") &&
      route.round === job.passenger.departure && typeof route.roundLabel === "string" && route.roundLabel);
    run.documentId = ready ? match.documentId : null;
    if (ready) {
      // This object stays exclusively in the service worker until dispatch().
      run.payload.routeId = route.id;
      run.payload.roundValue = route.roundLabel;
    }
    if (run.ready !== ready || (topDocumentId && run.topDocumentId !== topDocumentId)) {
      run.ready = ready;
      if (topDocumentId) run.topDocumentId = topDocumentId;
      await changePreparation(run, current => {
        current.status = ready ? "ready" : "preparing";
        current.topDocumentId = run.topDocumentId || null;
      });
    }
    await delay(ready ? 1500 : 250);
  }
}

function startPreparation(job) {
  const run = {
    id: job.id, tabId: job.tabId, topDocumentId: job.topDocumentId,
    injected: new Set(), documentId: null, ready: false, claimed: false, payload: localPayload(job)
  };
  session = run;
  prepare(run, job).catch(() => ordered(async () => {
    const { job: current } = await chrome.storage.local.get("job");
    if (session === run && current?.id === run.id && !run.claimed) {
      await finish(current, "failed", "เข้าถึงระบบจองรถไม่ได้ กรุณาตรวจสอบการเชื่อมต่อ");
    }
  })).catch(() => {});
}

function armTimer(at) {
  if (timerAt === at) return;
  clearTimeout(timer);
  timerAt = at;
  // Chrome alarms cover long waits, wake-up and restart. A local timer covers the exact second.
  if (at - Date.now() > 2_000_000_000) return;
  timer = setTimeout(() => { timerAt = null; wake(); }, Math.max(0, at - Date.now()));
}

async function backupAlarm(at) {
  const alarm = await chrome.alarms.get(ALARM);
  if (!alarm || Math.abs(alarm.scheduledTime - at) > 1) await chrome.alarms.create(ALARM, { when: at });
}

const noReceipt = "ยังยืนยันผลจากระบบจองไม่ได้ กรุณาตรวจสอบสถานะบนหน้าจองก่อนสร้างรายการใหม่";
const missed = "พ้นวินาทีที่ตั้งไว้แล้ว ระบบจึงไม่ได้ส่งคำขอจอง";
function submittedTime(value, job) {
  if (!Number.isSafeInteger(value) || value < Date.parse(job.dispatchedAt) || value > Date.now()) return null;
  const due = Date.parse(job.when);
  return value >= due && value < due + SEND_WINDOW ? new Date(value).toISOString() : null;
}

async function recordResult(id, reply) {
  const { job } = await chrome.storage.local.get("job");
  if (!job || job.id !== id || job.status !== "submitting") return;
  job.submittedAt = submittedTime(reply?.submittedAt, job);
  if (reply?.ok && reply.status === "confirmed" && job.submittedAt) {
    await finish(job, "confirmed", reply.message || "ระบบจองตอบรับการลงทะเบียนแล้ว");
  } else if (reply?.status === "failed" || (reply?.status === "missed" && !job.submittedAt)) {
    await finish(job, reply.status, reply.message || (reply.status === "missed" ? missed : "ระบบจองไม่รับรายการ"));
  } else {
    await finish(job, "unknown", reply?.message || noReceipt);
  }
}

async function dispatch(job) {
  // A restart between this claim and the official call is deliberately inconclusive.
  const run = session;
  run.claimed = true;
  job.status = "submitting";
  job.documentId = run.documentId;
  await chrome.storage.local.set({ job });
  const now = Date.now();
  if (now < run.payload.when || now >= run.payload.deadline) return finish(job, "missed", missed);
  job.dispatchedAt = new Date(now).toISOString();
  const response = chrome.scripting.executeScript({
    target: { tabId: run.tabId, documentIds: [run.documentId] }, world: "MAIN", injectImmediately: true,
    func: submitViaOfficialClient, args: [run.payload]
  }).then(results => results?.length === 1 && results[0].documentId === run.documentId ? results[0].result : null);
  let timeout;
  Promise.race([response, new Promise(resolve => { timeout = setTimeout(() => resolve(null), RESULT_WAIT); })])
    .catch(() => null)
    .then(reply => ordered(() => recordResult(job.id, reply)))
    .finally(() => clearTimeout(timeout)).catch(() => {});
  await chrome.storage.local.set({ job });
  await backupAlarm(now + RESULT_WAIT + 1000);
  return null;
}

async function reconcile() {
  const { job, last } = await chrome.storage.local.get(["job", "last"]);
  if (!job) return { job, last };
  if (job.action !== "submitDirect") {
    if (job.status === "submitting") return finish(job, "unknown", noReceipt);
    return finish(job, "cancelled", "รายการจากรุ่นเดิมสิ้นสุดแล้ว กรุณาตั้งเวลาส่งคำขอใหม่");
  }
  if (job.status === "submitting") {
    if (session?.id === job.id && session.claimed) return { job, last };
    return finish(job, "unknown", noReceipt);
  }
  const due = Date.parse(job.when);
  const now = Date.now();
  if (now >= due + SEND_WINDOW) return finish(job, "missed", missed);
  const start = due - PREPARE_LEAD;
  if (now < start) {
    armTimer(start);
    await backupAlarm(start);
    return { job, last };
  }
  if (session?.id !== job.id) {
    job.status = "preparing";
    await chrome.storage.local.set({ job });
    startPreparation(job);
  }
  if (now >= due && session.documentId) {
    const result = await dispatch(job);
    return result || { job, last };
  }
  armTimer(now < due ? due : Math.min(now + 25, due + SEND_WINDOW));
  await backupAlarm(now < due ? due : due + SEND_WINDOW);
  return { job, last };
}

async function external(message, sender) {
  const { pairedOrigin } = await chrome.storage.local.get("pairedOrigin");
  if (!pairedOrigin || !sender.url || new URL(sender.url).origin !== pairedOrigin ||
      (sender.origin && sender.origin !== pairedOrigin) || sender.frameId !== 0 || sender.id) {
    throw new Error("กรุณาเชื่อมต่อเว็บไซต์นี้จากหน้าต่างส่วนขยาย");
  }
  const state = await reconcile();
  const success = current => ({ ok: true, protocolVersion: 3, state: publicState(current) });
  if (message?.type === "status") return success(state);
  if (message?.type === "scheduleDirect" && message.action === "submitDirect") {
    if (state.job) throw new Error("มีรายการที่ตั้งเวลาอยู่แล้ว กรุณายกเลิกรายการเดิมก่อน");
    const job = validatedJob(message);
    // If storage fails, an orphan alarm has no job to execute.
    await chrome.alarms.create(ALARM, { when: Math.max(Date.now() + 1, Date.parse(job.when) - PREPARE_LEAD) });
    await chrome.storage.local.set({ job });
    return success(await reconcile());
  }
  if (message?.type === "cancel") {
    if (!state.job || state.job.status === "submitting" || state.job.id !== message.id || Date.now() >= Date.parse(state.job.when)) {
      throw new Error("รายการนี้เปลี่ยนสถานะแล้ว กรุณาตรวจสอบสถานะล่าสุด");
    }
    const result = await finish(state.job, "cancelled", "ยกเลิกการตั้งเวลาแล้ว");
    return success(result);
  }
  throw new Error("ไม่รู้จักคำสั่งนี้");
}

// Use the same site list as externally_connectable, including any exact custom
// dashboard domain added to the manifest by the person deploying this project.
function dashboardAllowed(origin) {
  if (!origin) return false;
  const url = new URL(origin);
  return chrome.runtime.getManifest().externally_connectable.matches.some(pattern => {
    const match = /^(https?):\/\/(\*\.)?([a-z.\d-]+)\/\*$/.exec(pattern);
    if (!match || url.protocol !== match[1] + ":") return false;
    return url.hostname === match[3] || Boolean(match[2] && url.hostname.endsWith("." + match[3]));
  });
}

async function popup(message, sender) {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html")) {
    throw new Error("คำสั่งนี้ต้องมาจากหน้าต่างส่วนขยาย");
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const origin = tab?.url ? new URL(tab.url).origin : null;
  const { pairedOrigin, job } = await chrome.storage.local.get(["pairedOrigin", "job"]);
  const eligible = origin && origin !== "null" && dashboardAllowed(origin);
  const paired = pairedOrigin === origin;
  const allowed = Boolean(eligible && (!job || paired));
  let note = "เชื่อมต่อเฉพาะแดชบอร์ดที่คุณเป็นผู้ดูแล";
  if (!eligible) note = "เปิดแดชบอร์ดบน Vercel หรือ localhost แล้วกดไอคอนส่วนขยายอีกครั้ง";
  else if (job && !paired) note = "มีรายการในเว็บไซต์เดิม กรุณายกเลิกหรือรอให้เสร็จก่อนเปลี่ยนเว็บไซต์";
  else if (paired) note = "เว็บไซต์นี้เชื่อมต่อกับส่วนขยายแล้ว";
  if (message?.type === "pairInfo") return { ok: true, tabId: tab?.id, origin, allowed, paired, note };
  if (message?.type !== "pair" || !allowed || message.tabId !== tab.id || message.origin !== origin) {
    throw new Error("กรุณาเปิดแดชบอร์ดและตรวจสอบที่อยู่เว็บไซต์อีกครั้ง");
  }
  if (!paired) await chrome.storage.local.set({ pairedOrigin: origin, last: null });
  const dashboard = new URL(tab.url);
  dashboard.hash = "extension=" + chrome.runtime.id;
  await chrome.tabs.update(tab.id, { url: dashboard.href });
  return { ok: true };
}

function handle(handler) {
  return (message, sender, reply) => {
    ordered(() => handler(message, sender)).then(reply, error => reply({ ok: false, error: error.message }));
    return true;
  };
}
const wake = () => ordered(reconcile).catch(() => {});
chrome.runtime.onMessageExternal.addListener(handle(external));
chrome.runtime.onMessage.addListener(handle(popup));
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === ALARM) wake(); });
chrome.runtime.onStartup.addListener(wake);
chrome.runtime.onInstalled.addListener(wake);
ordered(() => chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })).then(wake).catch(() => {});
