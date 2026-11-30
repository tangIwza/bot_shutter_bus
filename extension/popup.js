const pairButton = document.getElementById("pair");
const address = document.getElementById("origin");
const message = document.getElementById("message");
let current;

async function inspect() {
  current = await chrome.runtime.sendMessage({ type: "pairInfo" });
  if (!current?.ok) throw new Error(current?.error || "อ่านข้อมูลแท็บไม่ได้");
  address.textContent = current.origin || "เปิดแท็บแดชบอร์ดก่อนเชื่อมต่อ";
  message.textContent = current.note;
  pairButton.disabled = !current.allowed;
  pairButton.textContent = current.paired ? "เปิดการเชื่อมต่ออีกครั้ง" : "เชื่อมต่อเว็บไซต์นี้";
}

pairButton.addEventListener("click", async () => {
  pairButton.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({
      type: "pair",
      tabId: current.tabId,
      origin: current.origin
    });
    if (!result?.ok) throw new Error(result?.error || "เชื่อมต่อไม่สำเร็จ");
    message.textContent = "เชื่อมต่อแล้ว กลับไปตั้งเวลาที่หน้าแดชบอร์ดได้เลย";
    pairButton.textContent = "เชื่อมต่อแล้ว";
  } catch (error) {
    message.textContent = error.message;
    pairButton.disabled = false;
  }
});

inspect().catch(error => { message.textContent = error.message; });
