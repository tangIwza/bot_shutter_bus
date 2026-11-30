// Chrome serializes this function into the official Apps Script document. Keep
// its dependencies inside the function. The worker stores the one-shot claim.
async function submitViaOfficialClient(request) {
  const reject = (status, message) => ({ ok: false, status, message });
  const missed = () => reject("missed", "พ้นวินาทีที่กำหนดแล้ว จึงไม่ได้ส่งคำขอ");
  const unavailable = () => reject("failed", "ระบบจองยังไม่เปิดรับเส้นทางนี้ หรือรอบรถที่เลือกไม่พร้อม");
  const routeChanged = () => reject("failed", "ข้อมูลเส้นทางในระบบจองเปลี่ยนไป จึงไม่ได้ส่งคำขอ");
  const clientUnavailable = () => reject("failed", "ไคลเอนต์ Google Apps Script สำหรับลงทะเบียนยังไม่พร้อม");
  const { when, deadline, routeId, routeTitle, passenger, tripTime, roundValue } = request;
  const targetTitle = "มจธ.ราชบุรี-บางมด";
  if (!Number.isSafeInteger(when) || when % 1000 || deadline !== when + 1000 || Date.now() < when) {
    return reject("failed", "คำขอยังไม่ถึงเวลาส่งหรือเวลาไม่ถูกต้อง");
  }
  if (Date.now() >= deadline) return missed();
  if (routeTitle !== targetTitle || typeof routeId !== "string" || !routeId || !passenger ||
      typeof passenger.name !== "string" || !/^[ก-๙\s]+$/u.test(passenger.name.trim()) ||
      typeof passenger.studentId !== "string" || !/^\d{11}$/.test(passenger.studentId) ||
      typeof passenger.phone !== "string" || !/^\d{9,10}$/.test(passenger.phone) ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(tripTime)) return routeChanged();

  // These are the same public route configuration, clock correction and
  // availability function used by the shuttle page's one-second clock.
  if (typeof sysStatusCache === "undefined" || !Array.isArray(sysStatusCache?.routesData) ||
      typeof serverTimeOffset !== "number" || !Number.isFinite(serverTimeOffset) ||
      typeof updateRealtimeStatus !== "function" ||
      typeof google === "undefined" || !google.script?.run) return clientUnavailable();

  const normalize = text => String(text ?? "").normalize("NFC")
    .replace(/[\s\u200b-\u200d\ufeff]/gu, "").replace(/[‐‑‒–—−]/gu, "-");
  function matchingRound(raw) {
    if (typeof raw !== "string" || /เต็ม|ปิดรับ/u.test(raw)) return false;
    const times = [...raw.matchAll(/(?:^|[^\d])(\d{1,2})[:.](\d{2})(?!\d)/gu)];
    return times.length === 1 && times[0][1].padStart(2, "0") + ":" + times[0][2] === tripTime;
  }
  function inspectRoute() {
    const list = sysStatusCache.routesData;
    const matches = list.filter(item => normalize(item.title) === targetTitle);
    if (matches.length !== 1 || String(matches[0].id) !== routeId) return null;
    const route = matches[0];
    const rounds = Array.isArray(route.rounds) ? route.rounds.filter(matchingRound) : [];
    if (rounds.length !== 1 || rounds[0] !== roundValue) return null;
    const index = list.indexOf(route);
    const button = document.getElementById("btn_" + index);
    const badge = document.getElementById("badge_" + index);
    const card = button?.closest("#bookingCardsContainer .card");
    const heading = card?.querySelector(".card-header span.text-truncate");
    if (!card || !badge || !card.contains(badge) || normalize(heading?.textContent) !== targetTitle) return null;
    return { route, button, badge, round: rounds[0] };
  }

  // A background tab's next visual clock tick can be late. Refresh its normal
  // public availability with the page's real server-clock estimate. The
  // official function decides the opening day, time, closing rule and override.
  function currentGate() {
    const now = Date.now();
    const serverNow = now + serverTimeOffset;
    updateRealtimeStatus(new Date(serverNow));
    const entry = inspectRoute();
    if (!entry) return { error: routeChanged() };
    const state = sysStatusCache.routesStatus?.[routeId];
    const label = normalize(entry.badge.textContent);
    if (state?.override === "CLOSE") return { error: unavailable() };
    if (state?.active === true && !entry.button.disabled && !entry.button.matches("[aria-disabled='true'],.disabled") &&
        ["เปิดรับลงทะเบียน", "เปิดระบบ(บังคับ)"].includes(label) &&
        normalize(entry.button.textContent) === "ลงทะเบียนจอง") return { round: entry.round };
    const scheduled = /^เปิดรับจอง(\d{1,2}):(\d{2})น\.$/u.exec(label);
    if (!scheduled) return { error: unavailable() };
    const bkk = new Date(serverNow + 7 * 3600000);
    const msOfDay = ((bkk.getUTCHours() * 60 + bkk.getUTCMinutes()) * 60 + bkk.getUTCSeconds()) * 1000 + bkk.getUTCMilliseconds();
    const wait = (Number(scheduled[1]) * 60 + Number(scheduled[2])) * 60000 - msOfDay;
    return wait > 0 && now + wait < deadline ? { wait } : { error: unavailable() };
  }
  let gate = currentGate();
  if (gate.wait) {
    await new Promise(resolve => setTimeout(resolve, gate.wait));
    if (Date.now() >= deadline) return missed();
    gate = currentGate();
  }
  if (!gate.round) return gate.error || unavailable();
  const booking = {
    menu: routeId, userType: "นักศึกษา", name: passenger.name.trim(),
    studentId: passenger.studentId, phone: passenger.phone, round: gate.round
  };
  return new Promise(resolve => {
    let submittedAt = null;
    let timeout;
    const finish = result => { clearTimeout(timeout); resolve({ ...result, submittedAt }); };
    const unknown = () => finish(reject("unknown", "ส่งคำขอแล้ว แต่ยังยืนยันผลจากระบบจองไม่ได้ กรุณาตรวจสอบรายชื่อก่อนตั้งใหม่"));
    let runner;
    try {
      runner = google.script.run.withSuccessHandler(result => {
        if (result?.success === true) finish({ ok: true, status: "confirmed", message: "ระบบจองตอบรับการลงทะเบียนแล้ว" });
        else if (result?.success === false) finish(reject("failed", "ระบบจองไม่รับคำขอนี้ กรุณาตรวจสอบสถานะบนหน้าจอง"));
        else unknown();
      }).withFailureHandler(unknown);
    } catch { finish(clientUnavailable()); return; }
    if (typeof runner?.submitBooking !== "function") { finish(clientUnavailable()); return; }
    timeout = setTimeout(unknown, 22000);
    const now = Date.now();
    if (now < when || now >= deadline) { finish(missed()); return; }
    submittedAt = now;
    try {
      // The normal public student call. It uses no staff token and the same
      // payload that the public page builds when a student submits its form.
      runner.submitBooking(booking, null);
    } catch { unknown(); }
  });
}
