import { useCallback, useEffect, useRef, useState } from 'react';

// Derived from the public key embedded in the companion's manifest.
// A shared dashboard link cannot redirect passenger data to another extension.
export const extensionId = 'ejecclfodpbbcimnaliomdnnoehmbnac';
const connectHint = 'เปิดส่วนขยาย Shuttle Desk บนแท็บนี้ แล้วกดเชื่อมต่อเว็บไซต์นี้';
const updateHint = 'อัปเดตส่วนขยาย Shuttle Desk เป็นรุ่น 3 แล้วกด Reload ใน chrome://extensions';

export function sendCommand(message) {
  return new Promise((resolve, reject) => {
    const runtime = window.chrome?.runtime;
    if (!runtime?.sendMessage) {
      reject(new Error(connectHint));
      return;
    }
    const timer = setTimeout(() => reject(new Error('ส่วนขยายยังไม่ตอบกลับ กรุณาตรวจสอบสถานะก่อนลองอีกครั้ง')), 8000);
    try {
      runtime.sendMessage(extensionId, message, (reply) => {
        clearTimeout(timer);
        if (runtime.lastError || !reply) reject(new Error(connectHint));
        else if (!reply.ok) reject(new Error(reply.error || 'ส่วนขยายทำรายการไม่สำเร็จ'));
        else if (reply.protocolVersion !== 3) {
          reject(Object.assign(new Error(updateHint), { code: 'EXTENSION_VERSION' }));
        }
        else resolve(reply.state);
      });
    } catch {
      clearTimeout(timer);
      reject(new Error(connectHint));
    }
  });
}

export function scheduleFromState(state) {
  const item = state.job || state.last;
  if (!item) return null;
  const direct = item.action === 'submitDirect';
  return {
    id: item.id,
    runAt: Date.parse(item.when),
    tripTime: item.departure,
    status: item.status === 'confirmed' ? 'submitted' : item.status,
    submittedAt: direct && item.submittedAt ? Date.parse(item.submittedAt) : undefined,
    dispatchedAt: direct && item.dispatchedAt ? Date.parse(item.dispatchedAt) : undefined,
    message: item.message
  };
}

export function useController() {
  const [connected, setConnected] = useState(false);
  const [checking, setChecking] = useState(true);
  const [needsUpdate, setNeedsUpdate] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const sequence = useRef(0);
  const busy = useRef(false);
  const pendingStatus = useRef(null);

  const refresh = useCallback(() => {
    if (busy.current) return Promise.resolve();
    if (pendingStatus.current) return pendingStatus.current;
    const revision = ++sequence.current;
    const request = sendCommand({ type: 'status' }).then(state => {
      if (sequence.current === revision) {
        setSchedule(scheduleFromState(state));
        setConnected(true);
        setNeedsUpdate(false);
      }
    }).catch(error => {
      if (sequence.current === revision) {
        setConnected(false);
        setNeedsUpdate(error.code === 'EXTENSION_VERSION');
      }
      throw error;
    }).finally(() => {
      if (sequence.current === revision) setChecking(false);
      if (pendingStatus.current === request) pendingStatus.current = null;
    });
    pendingStatus.current = request;
    return request;
  }, []);

  useEffect(() => {
    function sync() { refresh().catch(() => {}); }
    function onPair() {
      if (window.location.hash === '#extension=' + extensionId) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        // Chrome can require one navigation after the initial extension install.
        if (!window.chrome?.runtime?.sendMessage) {
          window.location.reload();
          return;
        }
      }
      sync();
    }
    function onVisible() { if (!document.hidden) sync(); }
    onPair();
    window.addEventListener('hashchange', onPair);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(onVisible, 3000);
    return () => {
      ++sequence.current;
      clearInterval(timer);
      window.removeEventListener('hashchange', onPair);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  async function mutate(command) {
    if (busy.current) throw new Error('กำลังบันทึกรายการ');
    busy.current = true;
    ++sequence.current;
    pendingStatus.current = null;
    try {
      const state = await sendCommand(command);
      setSchedule(scheduleFromState(state));
      setConnected(true);
    } finally {
      busy.current = false;
      refresh().catch(() => {});
    }
  }

  return {
    connected, checking, needsUpdate, schedule, refresh,
    arm: ({ runAt, tripTime, fullName, studentId, phone }) => mutate({
      type: 'scheduleDirect', action: 'submitDirect', when: new Date(runAt).toISOString(),
      passenger: { name: fullName, studentId, phone, departure: tripTime }
    }),
    cancel: () => mutate({ type: 'cancel', id: schedule?.id })
  };
}
