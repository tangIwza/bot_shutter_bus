(() => {
  // Runs in the isolated world of the candidate Google Apps Script document.
  if (globalThis.__kmuttPublicRouteObserver) return;
  globalThis.__kmuttPublicRouteObserver = true;

  const title = "มจธ.ราชบุรี-บางมด";
  const compact = (value) => String(value ?? "").normalize("NFC")
    .replace(/[\s\u200b-\u200d\ufeff]/gu, "").replace(/[‐‑‒–—−]/gu, "-");
  const digits = (value) => value.replace(/[๐-๙]/gu, (digit) => String(digit.charCodeAt(0) - 0x0e50));

  function visible(element) {
    if (!element?.isConnected || element.closest("[hidden],[inert],[aria-hidden='true']")) return false;
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length !== 0;
  }

  function unique(scope, selector) {
    const elements = scope.querySelectorAll(selector);
    return elements.length === 1 ? elements[0] : null;
  }

  function publicCard() {
    const list = unique(document, "#bookingCardsContainer");
    if (!list) return null;
    const cards = [...list.querySelectorAll(".card")].filter((card) =>
      [...card.querySelectorAll(".card-header span.text-truncate")].some((heading) =>
        visible(heading) && compact(heading.textContent) === title));
    return cards.length === 1 ? cards[0] : null;
  }

  function routeId(button) {
    // The ordinary route button identifies its route through one string literal.
    // Never execute or guess a handler/ID if the page changes this markup.
    const handler = button.getAttribute("onclick") ?? "";
    const literal = handler.match(/^\s*openBooking\s*\(\s*'((?:[^'\\\r\n]|\\['"\\])+)'[\s]*\)\s*;?\s*$/u) ||
      handler.match(/^\s*openBooking\s*\(\s*"((?:[^"\\\r\n]|\\['"\\])+)"[\s]*\)\s*;?\s*$/u);
    if (!literal) return null;
    const id = literal[1].replace(/\\(['"\\])/gu, "$1");
    return id.length <= 160 && id.trim() === id && !/[\p{Cc}<>]/u.test(id) ? id : null;
  }

  function clockDisplay() {
    const clock = unique(document, "#liveClockDisplay");
    if (!visible(clock)) return null;
    const match = digits(compact(clock.textContent)).match(/^([01]?\d|2[0-3]):([0-5]\d):([0-5]\d)(?:น\.?)?$/u);
    return match ? match[1].padStart(2, "0") + ":" + match[2] + ":" + match[3] : null;
  }

  function gateState(badge, button) {
    const text = digits(compact(badge.textContent));
    const label = compact(button.textContent);
    const disabled = button.matches(":disabled,[aria-disabled='true'],.disabled");
    if (!disabled && label === "ลงทะเบียนจอง" && ["เปิดรับลงทะเบียน", "เปิดระบบ(บังคับ)"].includes(text)) {
      return { gate: "open", opensAt: null };
    }
    if (disabled && label === "ปิดรับลงทะเบียน") {
      const announced = text.match(/^เปิดรับจอง([01]?\d|2[0-3]):([0-5]\d)น\.?$/u);
      if (announced) return { gate: "scheduled", opensAt: announced[1].padStart(2, "0") + ":" + announced[2] };
    }
    return { gate: "closed", opensAt: null };
  }

  function offeredRound(panel, tripTime) {
    // Read only the public departure headings. Rider rows are outside this selector.
    const candidates = [];
    for (const label of panel.querySelectorAll("h6 > span.text-brand")) {
      if (!visible(label) || !compact(label.parentElement.textContent).startsWith("รอบรถ")) continue;
      const raw = label.textContent;
      const text = digits(compact(raw));
      const times = [...text.matchAll(/(?<!\d)([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/gu)];
      if (times.length !== 1 || times[0][1].padStart(2, "0") + ":" + times[0][2] !== tripTime) continue;
      const enabled = !label.closest("[aria-disabled='true'],.disabled,[disabled]");
      const validLabel = raw.length <= 40 && /^([01]?\d|2[0-3])[:.]([0-5]\d)(?:น\.?)?$/u.test(text);
      candidates.push(enabled && validLabel ? raw : null);
    }
    return candidates.length === 1 ? candidates[0] : null;
  }

  function inspect(tripTime) {
    if (typeof tripTime !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(tripTime)) return { target: false };
    const card = publicCard();
    if (!card) return { target: false };
    const button = unique(card, ".card-body button[id^='btn_']");
    const index = button?.id.match(/^btn_(\d+)$/u)?.[1];
    if (!visible(button) || !index) return { target: false };
    const id = routeId(button);
    const badge = unique(card, ".card-header #badge_" + index);
    const panel = unique(card, "#display_route_" + index);
    if (!id || !visible(badge) || !panel) return { target: false };
    const allButtons = card.closest("#bookingCardsContainer").querySelectorAll(".card-body > button[id^='btn_']");
    if ([...allButtons].filter((other) => routeId(other) === id).length !== 1) return { target: false };
    const roundLabel = offeredRound(panel, tripTime);
    const { gate, opensAt } = gateState(badge, button);
    return { target: true, route: {
      id, title, round: roundLabel ? tripTime : null, roundLabel,
      gate: roundLabel ? gate : "unavailable", opensAt, clock: clockDisplay(),
    } };
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "SHUTTLE_PROBE") return false;
    respond(inspect(message.tripTime));
    return false;
  });
})();
