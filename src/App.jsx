import { useEffect, useRef, useState } from 'react';
import {
  AlarmClock, Bus, CalendarClock, Check, ChevronRight,
  Clock3, Download, ExternalLink, LayoutDashboard, LockKeyhole, MapPin,
  Monitor, Plug, Puzzle, RefreshCw, Ticket, UserRound, X,
} from 'lucide-react';
import './styles.css';

const bookingUrl = 'https://script.google.com/macros/s/AKfycbwwLb0QhB1jLR63hIjzt6muQyBqPhb7cHyldVWX9dBSWCE699L-NHA4UyhBZcLeWxOTGQ/exec';
const timeZone = 'Asia/Bangkok';
const thaiDate = new Intl.DateTimeFormat('th-TH', {
  timeZone, day: 'numeric', month: 'short', year: 'numeric',
});
const thaiTime = new Intl.DateTimeFormat('en-GB', {
  timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const scheduledTime = new Intl.DateTimeFormat('en-GB', {
  timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const requestTime = new Intl.DateTimeFormat('en-GB', {
  timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
});
const jobLabels = {
  scheduled: 'เก็บข้อมูลแล้ว รอเวลาส่ง', preparing: 'กำลังเชื่อมต่อระบบจอง', ready: 'พร้อมส่งเมื่อถึงเวลา',
  submitting: 'กำลังส่งการจอง', submitted: 'ระบบจองรับรายการแล้ว', unknown: 'ยังยืนยันผลไม่ได้',
  failed: 'ส่งการจองไม่สำเร็จ', missed: 'พลาดเวลาส่ง', cancelled: 'ยกเลิกแล้ว', filled: 'งานจากส่วนขยายรุ่นเดิม',
};
const cancellableStatuses = ['scheduled', 'preparing', 'ready'];
const bangkokToday = () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true"><Bus size={25} strokeWidth={2} /></span>
      <div><strong>Shuttle Desk</strong><span>มจธ. ราชบุรี</span></div>
    </div>
  );
}

function Navigation({ openSetup, goToForm }) {
  return (
    <aside className="sidebar">
      <Brand />
      <nav aria-label="เมนูหลัก" className="side-nav">
        <p className="nav-heading">พื้นที่ทำงาน</p>
        <button type="button" onClick={goToForm} className="nav-item current" aria-current="page">
          <LayoutDashboard size={18} /><span>ตั้งเวลาส่งการจอง</span>
        </button>
        <button type="button" onClick={openSetup} className="nav-item" title="เชื่อมต่อส่วนขยาย">
          <Puzzle size={18} /><span>เชื่อมต่อส่วนขยาย</span>
        </button>
        <a href={bookingUrl} target="_blank" rel="noreferrer" className="nav-item portal-link" title="เปิดระบบจองรถตู้">
          <ExternalLink size={17} /><span>เปิดระบบจองรถตู้</span>
        </a>
      </nav>
      <div className="sidebar-foot"><Clock3 size={15} /><span>Asia/Bangkok <b>UTC+7</b></span></div>
    </aside>
  );
}

function RouteCard({ tripTime }) {
  return (
    <section className="route-card" aria-label="เส้นทาง มจธ.ราชบุรี-บางมด">
      <div className="route-main">
        <div className="route-caption"><Ticket size={17} /> เส้นทางที่เลือก</div>
        <div className="route-stops">
          <span>มจธ.ราชบุรี</span>
          <span className="route-line" aria-hidden="true"><i /><Bus size={23} strokeWidth={1.9} /><i /></span>
          <span>บางมด</span>
        </div>
        <div className="route-meta"><MapPin size={14} /><span>ขึ้นรถบริเวณหน้าหอสมุด</span><i aria-hidden="true" /><span>เที่ยวเดียว</span></div>
      </div>
      <div className="ticket-stub">
        <span className="route-caption"><Clock3 size={16} /> รอบเดินทาง</span>
        <b>{tripTime || '—'}</b>
        <span className="departure-unit">นาฬิกา</span>
      </div>
    </section>
  );
}

function BangkokClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(tick);
  }, []);
  return (
    <div className="bangkok-clock">
      <span className="clock-symbol"><Clock3 size={17} /></span>
      <div><span>เวลาประเทศไทย</span><b>{thaiTime.format(now)} น.</b></div>
    </div>
  );
}

function UpdateSteps() {
  return (
    <ol className="setup-steps">
      <li>ดาวน์โหลดส่วนขยาย v3 แล้วแตกไฟล์ทับในโฟลเดอร์เดิมที่ใช้ติดตั้ง โดยให้ <code>manifest.json</code> อยู่ที่เดิม</li>
      <li>เปิด <code>chrome://extensions</code> แล้วกด <b>Reload</b> ที่ Shuttle Desk ตรวจสอบว่าเป็นเวอร์ชัน 3</li>
      <li>รีเฟรชแดชบอร์ดและเชื่อมต่ออีกครั้งหากจำเป็น จากนั้นตั้งเวลาส่งการจองใหม่</li>
    </ol>
  );
}

function ConnectionGuide({ dialogRef, connected, needsUpdate, checking, refresh }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  async function check() {
    setPending(true);
    setMessage('');
    try { await refresh(); }
    catch (error) { setMessage(error.message || 'ตรวจสอบการเชื่อมต่อไม่สำเร็จ'); }
    finally { setPending(false); }
  }
  return (
    <dialog ref={dialogRef} className="setup-dialog" aria-labelledby="guide-title"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="guide-inner">
        <div className="flex items-start justify-between gap-3">
          <span className="icon-tile"><Puzzle size={22} /></span>
          <button type="button" className="close-button" aria-label="ปิดคำแนะนำ" onClick={() => dialogRef.current.close()}><X size={20} /></button>
        </div>
        <h2 id="guide-title">{needsUpdate ? 'อัปเดตส่วนขยายเป็น v3' : 'เชื่อมต่อส่วนขยาย Chrome'}</h2>
        <p>{needsUpdate ? 'ใช้ Shuttle Desk v3 เพื่อเตรียมข้อมูลไว้ในเครื่องและส่งคำขอจองเมื่อถึงเวลาที่ตั้งไว้' : 'ติดตั้ง Shuttle Desk v3 ใน Chrome บนคอมพิวเตอร์ที่จะใช้ส่งคำขอจอง'}</p>
        {needsUpdate ? <UpdateSteps /> : <>
        <ol className="setup-steps">
          <li><span>ดาวน์โหลดไฟล์ ZIP แล้วแตกไฟล์ลงในโฟลเดอร์บนเครื่อง</span></li>
          <li><span>เปิด <code>chrome://extensions</code> ใน Chrome แล้วเปิด <b>Developer mode</b> (โหมดนักพัฒนาซอฟต์แวร์)</span></li>
          <li><span>คลิก <b>Load unpacked</b> แล้วเลือกโฟลเดอร์ที่แตกไฟล์และมี <code>manifest.json</code></span></li>
          <li><span>กลับมาที่แท็บ Shuttle Desk เปิดส่วนขยายจากแถบเครื่องมือ Chrome แล้วกดปุ่มเชื่อมต่อ</span></li>
        </ol>
        <details className="my-3 text-sm"><summary className="cursor-pointer font-semibold">ติดตั้งรุ่นเดิมไว้อยู่แล้ว</summary><UpdateSteps /></details>
        </>}
        <p className={'connection-result ' + (connected ? 'connected' : '')} role="status">
          {connected ? <Check size={16} /> : <Plug size={16} />}
          {connected ? 'เชื่อมต่อส่วนขยายแล้ว' : message || (needsUpdate ? 'ต้องอัปเดตส่วนขยาย' : 'รอเชื่อมต่อส่วนขยาย')}
        </p>
        <div className="guide-actions">
          <a className="primary-button" href="/shuttle-extension.zip" download><Download size={16} />ดาวน์โหลดส่วนขยาย</a>
          <button type="button" className="outline-button" disabled={checking || pending} onClick={check}><RefreshCw size={15} />ตรวจสอบอีกครั้ง</button>
        </div>
      </div>
    </dialog>
  );
}

function JobStatus({ schedule, connected, needsUpdate, busy, cancel, openSetup }) {
  const status = schedule?.status;
  let tone = 'neutral';
  if (cancellableStatuses.includes(status) || status === 'submitting') tone = 'blue';
  if (status === 'submitted') tone = 'green';
  if (['failed', 'missed', 'unknown'].includes(status)) tone = 'amber';
  const time = schedule?.runAt;
  const submittedAt = schedule?.submittedAt;
  const dispatchedAt = schedule?.dispatchedAt;
  const delta = submittedAt - time;
  const canCancel = cancellableStatuses.includes(status) && time > Date.now();
  return (
    <section className="panel status-panel" aria-labelledby="status-title">
      <div className="panel-head"><span className="icon-tile"><CalendarClock size={19} /></span><h2 id="status-title">สถานะการตั้งเวลา</h2></div>
      <div className="status-body" aria-live="polite">
        <div className={'job-status ' + tone}><span />{jobLabels[status] || 'ยังไม่ได้ตั้งเวลา'}</div>
        <dl className="status-details">
          <div><dt>วันที่กำหนดส่ง</dt><dd>{Number.isFinite(time) ? thaiDate.format(time) : '—'}</dd></div>
          <div><dt>เวลาที่กำหนดส่ง</dt><dd>{Number.isFinite(time) ? scheduledTime.format(time) + ' น.' : '—'}</dd></div>
          <div><dt>รอบรถ</dt><dd>{schedule?.tripTime ? schedule.tripTime + ' น.' : '—'}</dd></div>
          {Number.isFinite(submittedAt) && <>
            <div><dt>เวลาที่เริ่มส่งคำขอ</dt><dd>{requestTime.format(submittedAt)} น.</dd></div>
            {Number.isFinite(delta) && <div><dt>เทียบกับเวลาที่ตั้ง</dt><dd>{delta === 0 ? 'ตรงเวลา' : (delta > 0 ? 'ช้า ' : 'เร็ว ') + (Math.abs(delta) / 1000).toFixed(3) + ' วินาที'}</dd></div>}
          </>}
          {!Number.isFinite(submittedAt) && Number.isFinite(dispatchedAt) &&
            <div><dt>เวลาส่งคำสั่งไปยังแท็บ</dt><dd>{requestTime.format(dispatchedAt)} น.</dd></div>}
        </dl>
        {status !== 'filled' && schedule?.message && <p className="job-message">{schedule.message}</p>}
        {status === 'unknown' && !schedule.message && <p className="job-message">ตรวจสอบสถานะในระบบจองรถตู้ก่อนตั้งงานใหม่ ระบบจะไม่ส่งซ้ำ</p>}
        {canCancel && <button type="button" className="outline-button cancel-button" disabled={busy || !connected} onClick={cancel}>ยกเลิกการตั้งเวลา</button>}
      </div>
      <div className="connection-footer">
        <span className="flex items-center gap-2"><Puzzle size={15} />ส่วนขยาย Chrome</span>
        <button type="button" className={connected ? 'paired-link' : 'setup-link'} onClick={openSetup}>
          {needsUpdate ? 'อัปเดตเป็น v3' : connected ? 'เชื่อมต่อแล้ว' : 'เชื่อมต่อ'}<ChevronRight size={14} />
        </button>
      </div>
    </section>
  );
}

function DetailsField({ label, ...props }) {
  return <label className="form-field"><span>{label}</span><input {...props} required /></label>;
}

export default function App({ controller }) {
  const { checking, schedule, needsUpdate } = controller;
  const connected = controller.connected && !needsUpdate;
  const [date, setDate] = useState(bangkokToday);
  const [time, setTime] = useState('');
  const [tripTime, setTripTime] = useState('17:00');
  const [fullName, setFullName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setup = useRef(null);
  const pageHeading = useRef(null);
  const openSetup = () => { if (!setup.current.open) setup.current.showModal(); };
  const active = cancellableStatuses.includes(schedule?.status) || schedule?.status === 'submitting';

  async function submit(event) {
    event.preventDefault();
    if (active || busy) return;
    if (!connected) { openSetup(); return; }
    if (!fullName.trim()) {
      setError('กรุณากรอกชื่อและนามสกุล');
      return;
    }
    const runAt = Date.parse(date + 'T' + time + '+07:00');
    if (!Number.isFinite(runAt) || runAt <= Date.now()) {
      setError('เลือกวันที่และเวลาในอนาคตตามเวลาประเทศไทย');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await controller.arm({ fullName: fullName.trim(), studentId, phone, tripTime, runAt });
      setFullName('');
      setStudentId('');
      setPhone('');
    } catch (cause) {
      setError(cause.message || 'ตั้งเวลาไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    setBusy(true);
    setError('');
    try { await controller.cancel(); }
    catch (cause) { setError(cause.message || 'ยกเลิกไม่สำเร็จ กรุณาลองอีกครั้ง'); }
    finally { setBusy(false); }
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">ข้ามไปยังเนื้อหา</a>
      <Navigation openSetup={openSetup} goToForm={() => { pageHeading.current.focus(); pageHeading.current.scrollIntoView({ block: 'start' }); }} />
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs"><LayoutDashboard size={16} /><span>พื้นที่ทำงาน</span><ChevronRight size={14} /><strong>รถตู้สวัสดิการ</strong></div>
          <button type="button" className={'connection-chip ' + (connected ? 'chip-green' : 'chip-amber')} onClick={openSetup}>
            <span className="status-dot" />{checking ? 'กำลังตรวจสอบ' : needsUpdate ? 'อัปเดตส่วนขยายเป็น v3' : connected ? 'เชื่อมต่อ Chrome แล้ว' : 'รอเชื่อมต่อ Chrome'}
          </button>
        </header>
        <main id="main" className="main-content">
          <div className="page-heading">
            <div><h1 ref={pageHeading} tabIndex="-1">ตั้งเวลาส่งการจอง</h1><p>เตรียมข้อมูลผู้โดยสารไว้ในเครื่อง แล้วเลือกเวลาที่ต้องการให้ Chrome ส่งคำขอจองรถตู้</p></div>
            <BangkokClock />
          </div>
          <RouteCard tripTime={active ? schedule.tripTime : tripTime} />
          <div className="content-grid">
            <form className="panel" onSubmit={submit} autoComplete="off">
              <div className="form-section">
                <div className="section-heading"><span className="icon-tile"><UserRound size={20} /></span><h2>ข้อมูลผู้โดยสาร</h2><span className="passenger-type">นักศึกษา</span></div>
                <fieldset disabled={busy || active} className="field-grid">
                  <label className="form-field wide"><span>ชื่อ-นามสกุล</span><input name="fullName" type="text" value={fullName} required
                    autoComplete="name" pattern={'[ก-๙\\s]+'} title="กรอกชื่อและนามสกุลเป็นภาษาไทย"
                    placeholder="ชื่อและนามสกุลภาษาไทย" onChange={(e) => setFullName(e.target.value)} /></label>
                  <DetailsField label="รหัสนักศึกษา" name="studentId" type="text" inputMode="numeric" pattern="[0-9]{11}" maxLength={11}
                    value={studentId} placeholder="ตัวเลข 11 หลัก" title="กรอกรหัสนักศึกษา 11 หลัก" onChange={(e) => setStudentId(e.target.value)} />
                  <DetailsField label="เบอร์โทรศัพท์ที่ติดต่อ" name="phone" type="tel" inputMode="numeric" value={phone} autoComplete="tel-national"
                    maxLength={10} pattern="[0-9]{9,10}" title="กรอกเบอร์โทรศัพท์ 9 หรือ 10 หลัก"
                    placeholder="ตัวเลข 9–10 หลัก" onChange={(e) => setPhone(e.target.value)} />
                </fieldset>
              </div>
              <div className="form-section scheduling">
                <div className="section-heading"><span className="icon-tile"><AlarmClock size={20} /></span><h2>กำหนดเวลา</h2></div>
                <fieldset disabled={busy || active} className="field-grid">
                  <DetailsField label="วันที่ส่งการจอง" type="date" name="submitDate" value={date} min={bangkokToday()} onChange={(e) => setDate(e.target.value)} />
                  <DetailsField label="เวลาส่งการจอง (ไทย)" type="time" name="submitTime" step="1" value={time} onChange={(e) => setTime(e.target.value)} />
                  <div className="departure-row wide">
                    <DetailsField label="รอบรถที่ต้องการ" type="time" name="departure" step="60" value={tripTime} onChange={(e) => setTripTime(e.target.value)} />
                    <p>ระบุรอบเดินทางที่มีให้เลือกในระบบจองรถตู้</p>
                  </div>
                </fieldset>
              </div>
              <div className="form-footer">
                {error && <p role="alert" className="form-error">{error}</p>}
                <span className="local-note"><LockKeyhole size={14} />เก็บข้อมูลบน Chrome เครื่องนี้</span>
                <button type={connected ? 'submit' : 'button'} disabled={active || busy || checking}
                  onClick={connected ? undefined : openSetup} className="primary-button">
                  <CalendarClock size={17} />
                  {busy ? 'กำลังบันทึก' : needsUpdate ? 'อัปเดตส่วนขยายเป็น v3' : !connected ? 'เชื่อมต่อ Chrome เพื่อตั้งเวลา' : active ? 'มีงานที่ตั้งเวลาอยู่' : 'ตั้งเวลาส่งการจอง'}
                </button>
              </div>
            </form>
            <div className="side-panels">
              <JobStatus schedule={schedule} connected={connected} needsUpdate={needsUpdate} busy={busy} cancel={cancel} openSetup={openSetup} />
              <section className="run-note"><div className="flex items-center gap-2"><Monitor size={18} /><h2>การส่งการจองอัตโนมัติ</h2></div>
                <p>เปิด Chrome และให้เครื่องตื่นอยู่ ส่วนขยายเปิดระบบจองในแท็บเบื้องหลังก่อนถึงเวลาประมาณ 1 นาที ให้เปิดแท็บนั้นไว้เพื่อส่งคำขอจองหนึ่งครั้งในวินาทีที่กำหนด</p>
                <p>ส่วนขยายใช้เวลาจากเครื่อง หากระบบจองยังไม่เปิดตลอดวินาทีนั้นหรือ Chrome ทำงานไม่ทัน งานจะหมดเวลา ระบบจองอาจได้รับคำขอหลังเวลาเริ่มส่ง และเป็นผู้จัดสรรที่นั่ง</p>
              </section>
            </div>
          </div>
        </main>
      </div>
      <ConnectionGuide dialogRef={setup} connected={connected} needsUpdate={needsUpdate} checking={checking} refresh={controller.refresh} />
    </div>
  );
}
