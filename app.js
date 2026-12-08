"use strict";

const VALID_FACES = ["digital", "analog", "square", "roman", "radial", "neon"];
const ROMAN_NUMERALS = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_WIDGETS = 6;
const MOBILE_BREAKPOINT = 760;
const WIDGETS_STORAGE_KEY = "my-clock-widgets-v1";

const TIMEZONE_META = {
  local: { heading: "LOCAL TIME", short: "로컬" },
  "Asia/Seoul": { heading: "서울 · KST", short: "서울" },
  "Asia/Tokyo": { heading: "도쿄 · JST", short: "도쿄" },
  "America/New_York": { heading: "뉴욕 · US EAST", short: "뉴욕" },
  "America/Los_Angeles": { heading: "LA · US WEST", short: "LA" },
  "Europe/London": { heading: "런던 · UK", short: "런던" },
  "Europe/Paris": { heading: "파리 · CET", short: "파리" },
  "Australia/Sydney": { heading: "시드니 · AEST", short: "시드니" },
  UTC: { heading: "UTC · 협정세계시", short: "UTC" },
};

const RING_CIRC = {
  hours: 2 * Math.PI * 58,
  minutes: 2 * Math.PI * 72,
  seconds: 2 * Math.PI * 86,
};

const widgetsLayer = document.getElementById("widgets-layer");
const widgetTemplate = document.getElementById("clock-widget-template");
const addWidgetButton = document.getElementById("add-widget");
const arrangeWidgetsButton = document.getElementById("arrange-widgets");
const allPipButton = document.getElementById("all-pip-widget");
const widgetCountEl = document.getElementById("widget-count");
const workspaceStatus = document.getElementById("workspace-status");

const canvas = document.createElement("canvas");
canvas.width = 720;
canvas.height = 405;
const ctx = canvas.getContext("2d");
const video = document.createElement("video");
video.muted = true;
video.playsInline = true;

const timeFormatterCache = new Map();
const dateFormatterCache = new Map();

const widgets = [];
let nextWidgetSeq = 1;
let maxZ = 10;
let activeWidgetId = null;
let pipMode = null; // null | { type: "single", widgetId: string } | { type: "all" }

function isMobileLayout() {
  return window.innerWidth <= MOBILE_BREAKPOINT;
}

function createSvgElement(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, String(value)));
  return el;
}

function getTimeParts(now, timeZone) {
  if (!timeZone || timeZone === "local") {
    return {
      hours24: now.getHours(),
      minutes: now.getMinutes(),
      seconds: now.getSeconds(),
    };
  }
  try {
    let formatter = timeFormatterCache.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
      timeFormatterCache.set(timeZone, formatter);
    }
    const parts = formatter.formatToParts(now);
    let hours24 = 0;
    let minutes = 0;
    let seconds = 0;
    for (const part of parts) {
      if (part.type === "hour") hours24 = Number(part.value) % 24;
      else if (part.type === "minute") minutes = Number(part.value);
      else if (part.type === "second") seconds = Number(part.value);
    }
    return { hours24, minutes, seconds };
  } catch (_) {
    return {
      hours24: now.getHours(),
      minutes: now.getMinutes(),
      seconds: now.getSeconds(),
    };
  }
}

function formatKoreanDate(now, timeZone) {
  const key = timeZone || "local";
  try {
    let formatter = dateFormatterCache.get(key);
    if (!formatter) {
      const options = {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "long",
      };
      if (key !== "local") options.timeZone = key;
      formatter = new Intl.DateTimeFormat("ko-KR", options);
      dateFormatterCache.set(key, formatter);
    }
    return formatter.format(now);
  } catch (_) {
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    }).format(now);
  }
}

function getDisplayStrings(now, w) {
  const { hours24, minutes, seconds } = getTimeParts(now, w.timezone);
  const is12h = w.format === "12";
  const hour = is12h ? (hours24 % 12 || 12) : hours24;
  const suffix = is12h ? (hours24 < 12 ? "오전" : "오후") : "";
  // 12시간제의 시는 앞자리 0 없이(예: 9) 표시해 24시간제(09)와 구분한다.
  const hourText = is12h ? String(hour) : String(hour).padStart(2, "0");
  const minText = String(minutes).padStart(2, "0");
  const secText = String(seconds).padStart(2, "0");
  return { hours24, minutes, seconds, is12h, hour, suffix, hourText, minText, secText };
}

function buildDialDetails(card, radialEls) {
  const analogTicks = card.querySelector('[data-role="analog-ticks"]');
  for (let i = 0; i < 60; i++) {
    const isHour = i % 5 === 0;
    const rad = (i * 6 * Math.PI) / 180;
    const r1 = isHour ? 84 : 89;
    const r2 = 93;
    analogTicks.appendChild(createSvgElement("line", {
      x1: (110 + r1 * Math.sin(rad)).toFixed(2),
      y1: (110 - r1 * Math.cos(rad)).toFixed(2),
      x2: (110 + r2 * Math.sin(rad)).toFixed(2),
      y2: (110 - r2 * Math.cos(rad)).toFixed(2),
      stroke: isHour ? "#526579" : "#b5c1cd",
      "stroke-width": isHour ? 2.4 : 1.1,
      "stroke-linecap": "round",
    }));
  }

  const squareTicks = card.querySelector('[data-role="square-ticks"]');
  for (let i = 0; i < 60; i++) {
    const rad = (i * 6 * Math.PI) / 180;
    if (i % 5 === 0) {
      const isCardinal = i % 15 === 0;
      const r1 = isCardinal ? 67 : 74;
      const r2 = 82;
      squareTicks.appendChild(createSvgElement("line", {
        x1: (110 + r1 * Math.sin(rad)).toFixed(2),
        y1: (110 - r1 * Math.cos(rad)).toFixed(2),
        x2: (110 + r2 * Math.sin(rad)).toFixed(2),
        y2: (110 - r2 * Math.cos(rad)).toFixed(2),
        stroke: isCardinal ? "#f5f3ee" : "#8a9bb1",
        "stroke-width": isCardinal ? 4.2 : 2.4,
        "stroke-linecap": "round",
      }));
    } else {
      squareTicks.appendChild(createSvgElement("circle", {
        cx: (110 + 82 * Math.sin(rad)).toFixed(2),
        cy: (110 - 82 * Math.cos(rad)).toFixed(2),
        r: 0.95,
        fill: "#53657d",
      }));
    }
  }

  const romanTicks = card.querySelector('[data-role="roman-ticks"]');
  for (let i = 0; i < 60; i++) {
    const isHour = i % 5 === 0;
    const rad = (i * 6 * Math.PI) / 180;
    romanTicks.appendChild(createSvgElement("line", {
      x1: (110 + 88 * Math.sin(rad)).toFixed(2),
      y1: (110 - 88 * Math.cos(rad)).toFixed(2),
      x2: (110 + 93 * Math.sin(rad)).toFixed(2),
      y2: (110 - 93 * Math.cos(rad)).toFixed(2),
      stroke: isHour ? "#5f4c35" : "#9d8a6d",
      "stroke-width": isHour ? 1.8 : 0.9,
    }));
  }

  const romanNumeralsGroup = card.querySelector('[data-role="roman-numerals"]');
  ROMAN_NUMERALS.forEach((label, i) => {
    const rad = (i * 30 * Math.PI) / 180;
    const text = createSvgElement("text", {
      x: (110 + 73 * Math.sin(rad)).toFixed(2),
      y: (110 - 73 * Math.cos(rad)).toFixed(2),
    });
    text.textContent = label;
    romanNumeralsGroup.appendChild(text);
  });

  ["hours", "minutes", "seconds"].forEach(key => {
    radialEls[key].style.strokeDasharray = `${RING_CIRC[key]}`;
  });
}

function setRingProgress(el, circumference, ratio) {
  const clamped = Math.max(0.01, Math.min(1, ratio));
  el.style.strokeDashoffset = `${circumference * (1 - clamped)}`;
}

function sanitizeConfig(raw) {
  const face = VALID_FACES.includes(raw && raw.face) ? raw.face : "digital";
  const format = raw && raw.format === "12" ? "12" : "24";
  const size = Math.max(70, Math.min(150, Number(raw && raw.size) || 100));
  const timezone = raw && TIMEZONE_META[raw.timezone] ? raw.timezone : "local";
  const compact = Boolean(raw && raw.compact);
  const moved = Boolean(raw && raw.moved && Number.isFinite(raw.x) && Number.isFinite(raw.y));
  const x = moved ? Number(raw.x) : null;
  const y = moved ? Number(raw.y) : null;
  const z = Number.isFinite(raw && raw.z) ? Number(raw.z) : 1;
  return { face, format, size, timezone, compact, moved, x, y, z };
}

function loadInitialConfigs() {
  try {
    const saved = JSON.parse(localStorage.getItem(WIDGETS_STORAGE_KEY));
    if (Array.isArray(saved) && saved.length > 0) {
      return saved.slice(0, MAX_WIDGETS).map(sanitizeConfig);
    }
  } catch (_) {}

  // 기존 단일 시계 설정이 있으면 첫 번째 위젯으로 이어받는다.
  const legacy = {};
  try {
    legacy.format = localStorage.getItem("my-clock-format") === "12" ? "12" : "24";
    const savedFace = localStorage.getItem("my-clock-face");
    if (VALID_FACES.includes(savedFace)) legacy.face = savedFace;
    const savedSize = Number(localStorage.getItem("my-clock-size"));
    if (Number.isFinite(savedSize) && savedSize > 0) legacy.size = savedSize;
    const savedPos = JSON.parse(localStorage.getItem("my-clock-position"));
    if (savedPos && Number.isFinite(savedPos.x) && Number.isFinite(savedPos.y)) {
      legacy.moved = true;
      legacy.x = savedPos.x;
      legacy.y = savedPos.y;
    }
  } catch (_) {}

  return [sanitizeConfig(legacy)];
}

function saveWidgets() {
  const payload = widgets.map(w => ({
    face: w.face,
    format: w.format,
    size: w.size,
    timezone: w.timezone,
    compact: w.compact,
    moved: w.moved,
    x: w.x,
    y: w.y,
    z: w.z,
  }));
  try {
    localStorage.setItem(WIDGETS_STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
}

function updateLayerHeight() {
  if (isMobileLayout()) {
    widgetsLayer.style.minHeight = "";
    return;
  }
  let minRequired = 520;
  widgets.forEach(w => {
    const h = w.el.offsetHeight || 420;
    const needed = w.moved ? (w.el.offsetTop + h + 40) : (h + 56);
    if (needed > minRequired) minRequired = needed;
  });
  widgetsLayer.style.minHeight = `${Math.ceil(minRequired)}px`;
}

function updatePipButtonsUI() {
  const isPipOpen = document.pictureInPictureElement === video;
  widgets.forEach(w => {
    const active = isPipOpen && pipMode && pipMode.type === "single" && pipMode.widgetId === w.id;
    w.els.pipButton.classList.toggle("is-pip-active", active);
    w.els.pipButton.textContent = active ? "위젯 닫기" : "바탕화면 위젯";
  });
  const allActive = isPipOpen && pipMode && pipMode.type === "all";
  allPipButton.classList.toggle("is-pip-active", allActive);
  allPipButton.textContent = allActive ? "전체 위젯 닫기" : "전체 바탕화면 위젯";
}

function syncWorkspaceUI() {
  const count = widgets.length;
  document.body.classList.toggle("multi-widget", count > 1);
  widgetCountEl.textContent = `위젯 ${count} / ${MAX_WIDGETS}`;
  addWidgetButton.disabled = count >= MAX_WIDGETS;
  allPipButton.hidden = count < 2;

  widgets.forEach((w, index) => {
    w.els.brandTitle.textContent = count > 1 ? `MY CLOCK #${index + 1}` : "MY CLOCK";
    w.els.closeButton.hidden = count <= 1;
    w.el.classList.toggle("is-active", w.id === activeWidgetId);
  });

  updatePipButtonsUI();
  updateLayerHeight();
}

function bringToFront(w, save = true) {
  maxZ += 1;
  w.z = maxZ;
  w.el.style.zIndex = String(w.z);
  activeWidgetId = w.id;
  widgets.forEach(item => {
    item.el.classList.toggle("is-active", item.id === activeWidgetId);
  });
  if (save) saveWidgets();
}

function moveWidgetTo(w, x, y, save = true) {
  if (isMobileLayout()) return;
  const maxX = Math.max(12, widgetsLayer.clientWidth - w.el.offsetWidth - 12);
  const maxY = Math.max(8, window.innerHeight * 2.5 - w.el.offsetHeight);
  const clampedX = Math.round(Math.max(12, Math.min(maxX, x)));
  const clampedY = Math.round(Math.max(8, Math.min(maxY, y)));

  w.moved = true;
  w.x = clampedX;
  w.y = clampedY;
  w.el.classList.add("moved");
  w.el.style.left = `${clampedX}px`;
  w.el.style.top = `${clampedY}px`;
  updateLayerHeight();
  if (save) saveWidgets();
}

function setWidgetSize(w, value, save = true) {
  const amount = Math.max(70, Math.min(150, Number(value) || 100));
  w.size = amount;
  w.els.sizeInput.value = String(amount);
  w.els.sizeValue.value = `${amount}%`;
  w.el.style.setProperty("--size", String(amount / 100));
  if (w.moved && !isMobileLayout()) {
    moveWidgetTo(w, w.x, w.y, false);
  } else {
    updateLayerHeight();
  }
  if (save) saveWidgets();
}

function applyWidgetPreferences(w, save = true) {
  w.els.clockFaces.forEach(el => {
    el.hidden = el.dataset.clockFace !== w.face;
  });
  w.els.faceButtons.forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.face === w.face));
  });
  w.els.formatSelect.value = w.format;
  w.els.timezoneSelect.value = w.timezone;
  const tzInfo = TIMEZONE_META[w.timezone] || TIMEZONE_META.local;
  w.els.zoneHeading.textContent = tzInfo.heading;

  w.el.classList.toggle("is-compact", w.compact);
  w.els.compactButton.setAttribute("aria-expanded", String(!w.compact));
  w.els.compactButton.textContent = w.compact ? "설정" : "접기";

  if (w.moved && !isMobileLayout()) {
    moveWidgetTo(w, w.x, w.y, false);
  } else {
    updateLayerHeight();
  }

  w.lastDateKey = "";
  updateSingleClock(w, new Date());
  if (save) saveWidgets();
}

function arrangeWidgets(save = true) {
  if (widgets.length === 0) return;

  if (isMobileLayout()) {
    widgets.forEach(w => {
      w.moved = false;
      w.x = null;
      w.y = null;
      w.el.classList.remove("moved");
      w.el.style.left = "";
      w.el.style.top = "";
    });
    if (save) saveWidgets();
    return;
  }

  if (widgets.length === 1) {
    const w = widgets[0];
    w.moved = false;
    w.x = null;
    w.y = null;
    w.el.classList.remove("moved");
    w.el.style.left = "";
    w.el.style.top = "";
    updateLayerHeight();
    if (save) saveWidgets();
    return;
  }

  const padX = 24;
  const gapX = 24;
  const gapY = 24;
  const availableW = Math.max(320, widgetsLayer.clientWidth - padX * 2);

  // 각 위젯의 실제 크기를 기준으로 줄 바꿈 행을 구성해 겹치지 않게 배치한다.
  const rows = [];
  let currentRow = [];
  let currentRowW = 0;

  widgets.forEach(w => {
    const cardW = w.el.offsetWidth || 440;
    const cardH = w.el.offsetHeight || 420;
    const nextW = currentRow.length === 0 ? cardW : currentRowW + gapX + cardW;
    if (currentRow.length > 0 && nextW > availableW) {
      rows.push({ items: currentRow, width: currentRowW });
      currentRow = [{ w, cardW, cardH }];
      currentRowW = cardW;
    } else {
      currentRow.push({ w, cardW, cardH });
      currentRowW = nextW;
    }
  });
  if (currentRow.length > 0) {
    rows.push({ items: currentRow, width: currentRowW });
  }

  let cursorY = 18;
  rows.forEach(row => {
    let cursorX = Math.max(padX, Math.floor((widgetsLayer.clientWidth - row.width) / 2));
    let rowMaxH = 0;
    row.items.forEach(item => {
      moveWidgetTo(item.w, cursorX, cursorY, false);
      cursorX += item.cardW + gapX;
      if (item.cardH > rowMaxH) rowMaxH = item.cardH;
    });
    cursorY += rowMaxH + gapY;
  });

  updateLayerHeight();
  if (save) saveWidgets();
}

function createWidget(rawConfig, options = {}) {
  const config = sanitizeConfig(rawConfig);
  const id = `w-${nextWidgetSeq++}`;
  const fragment = widgetTemplate.content.cloneNode(true);
  const card = fragment.querySelector(".clock-card");
  card.dataset.widgetId = id;

  // SVG 그라디언트와 접근성 레이블 ID를 위젯별로 고유하게 할당한다.
  const bezelGradId = `roman-bezel-${id}`;
  const dialGradId = `roman-dial-${id}`;
  const bezelGrad = card.querySelector('[data-role="roman-bezel-grad"]');
  const dialGrad = card.querySelector('[data-role="roman-dial-grad"]');
  const dialCircle = card.querySelector('[data-role="roman-dial-circle"]');
  bezelGrad.id = bezelGradId;
  dialGrad.id = dialGradId;
  dialCircle.setAttribute("fill", `url(#${dialGradId})`);
  dialCircle.setAttribute("stroke", `url(#${bezelGradId})`);

  const faceLabelId = `face-picker-label-${id}`;
  const faceLabel = card.querySelector('[data-role="face-picker-label"]');
  const facePicker = card.querySelector('[data-role="face-picker"]');
  faceLabel.id = faceLabelId;
  facePicker.setAttribute("aria-labelledby", faceLabelId);

  const sizeInputId = `size-${id}`;
  const sizeInput = card.querySelector('[data-role="size"]');
  const sizeLabel = card.querySelector('[data-role="size-label"]');
  const sizeValue = card.querySelector('[data-role="size-value"]');
  sizeInput.id = sizeInputId;
  sizeLabel.setAttribute("for", sizeInputId);
  sizeValue.setAttribute("for", sizeInputId);

  const radial = {
    hours: card.querySelector('[data-role="ring-hours"]'),
    minutes: card.querySelector('[data-role="ring-minutes"]'),
    seconds: card.querySelector('[data-role="ring-seconds"]'),
    hm: card.querySelector('[data-role="radial-hm"]'),
    sec: card.querySelector('[data-role="radial-sec"]'),
  };

  buildDialDetails(card, radial);

  maxZ = Math.max(maxZ, config.z);
  const w = {
    id,
    el: card,
    face: config.face,
    format: config.format,
    size: config.size,
    timezone: config.timezone,
    compact: config.compact,
    moved: config.moved,
    x: config.x,
    y: config.y,
    z: config.z,
    lastDateKey: "",
    els: {
      handle: card.querySelector('[data-role="drag-handle"]'),
      brandTitle: card.querySelector('[data-role="brand-title"]'),
      zoneHeading: card.querySelector('[data-role="zone-heading"]'),
      formatSelect: card.querySelector('[data-role="format"]'),
      timezoneSelect: card.querySelector('[data-role="timezone"]'),
      pipButton: card.querySelector('[data-role="widget-pip"]'),
      compactButton: card.querySelector('[data-role="toggle-compact"]'),
      closeButton: card.querySelector('[data-role="close-widget"]'),
      status: card.querySelector('[data-role="widget-status"]'),
      facePicker,
      faceButtons: Array.from(card.querySelectorAll(".face-option")),
      clockFaces: Array.from(card.querySelectorAll(".clock-face")),
      tiles: [
        card.querySelector('[data-role="hours"]'),
        card.querySelector('[data-role="minutes"]'),
        card.querySelector('[data-role="seconds"]'),
      ],
      analogHands: {
        hour: card.querySelector('[data-role="analog-hour"]'),
        minute: card.querySelector('[data-role="analog-minute"]'),
        second: card.querySelector('[data-role="analog-second"]'),
      },
      squareHands: {
        hour: card.querySelector('[data-role="square-hour"]'),
        minute: card.querySelector('[data-role="square-minute"]'),
        second: card.querySelector('[data-role="square-second"]'),
      },
      romanHands: {
        hour: card.querySelector('[data-role="roman-hour"]'),
        minute: card.querySelector('[data-role="roman-minute"]'),
        second: card.querySelector('[data-role="roman-second"]'),
      },
      radial,
      neon: {
        hours: card.querySelector('[data-role="neon-hours"]'),
        minutes: card.querySelector('[data-role="neon-minutes"]'),
        seconds: card.querySelector('[data-role="neon-seconds"]'),
        progress: card.querySelector('[data-role="neon-progress"]'),
      },
      period: card.querySelector('[data-role="period"]'),
      accessibleTime: card.querySelector('[data-role="accessible-time"]'),
      date: card.querySelector('[data-role="date"]'),
      sizeInput,
      sizeValue,
      resetButton: card.querySelector('[data-role="reset"]'),
    },
  };

  card.style.zIndex = String(w.z);
  widgetsLayer.appendChild(card);
  widgets.push(w);

  // 이벤트 연결
  card.addEventListener("pointerdown", () => bringToFront(w, true));

  w.els.formatSelect.addEventListener("change", () => {
    w.format = w.els.formatSelect.value === "12" ? "12" : "24";
    applyWidgetPreferences(w, true);
  });

  w.els.timezoneSelect.addEventListener("change", () => {
    const val = w.els.timezoneSelect.value;
    w.timezone = TIMEZONE_META[val] ? val : "local";
    applyWidgetPreferences(w, true);
  });

  w.els.faceButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const faceName = btn.dataset.face;
      if (!VALID_FACES.includes(faceName) || faceName === w.face) return;
      w.face = faceName;
      applyWidgetPreferences(w, true);
    });
  });

  w.els.facePicker.addEventListener("keydown", event => {
    const stepMap = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const step = stepMap[event.key];
    if (!step) return;
    const index = w.els.faceButtons.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    const nextIndex = (index + step + w.els.faceButtons.length) % w.els.faceButtons.length;
    w.els.faceButtons[nextIndex].focus();
    w.face = w.els.faceButtons[nextIndex].dataset.face;
    applyWidgetPreferences(w, true);
  });

  w.els.compactButton.addEventListener("click", event => {
    event.stopPropagation();
    w.compact = !w.compact;
    applyWidgetPreferences(w, true);
  });

  w.els.closeButton.addEventListener("click", event => {
    event.stopPropagation();
    removeWidget(w.id);
  });

  w.els.pipButton.addEventListener("click", () => toggleSinglePiP(w));

  w.els.sizeInput.addEventListener("input", () => {
    setWidgetSize(w, w.els.sizeInput.value, true);
  });

  w.els.resetButton.addEventListener("click", () => {
    w.moved = false;
    w.x = null;
    w.y = null;
    w.el.classList.remove("moved");
    w.el.style.left = "";
    w.el.style.top = "";
    bringToFront(w, false);
    updateLayerHeight();
    saveWidgets();
  });

  // 드래그 이동 (상단 손잡이)
  let drag = null;
  w.els.handle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || isMobileLayout()) return;
    if (event.target.closest("button")) return;
    bringToFront(w, false);
    const rect = card.getBoundingClientRect();
    drag = {
      id: event.pointerId,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
    };
    w.els.handle.setPointerCapture(event.pointerId);
  });

  w.els.handle.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    const layerRect = widgetsLayer.getBoundingClientRect();
    moveWidgetTo(
      w,
      event.clientX - layerRect.left - drag.dx,
      event.clientY - layerRect.top - drag.dy,
      false
    );
  });

  const endDrag = () => {
    if (!drag) return;
    drag = null;
    saveWidgets();
  };
  w.els.handle.addEventListener("pointerup", endDrag);
  w.els.handle.addEventListener("pointercancel", endDrag);

  w.els.handle.addEventListener("keydown", event => {
    if (isMobileLayout()) return;
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!directions[event.key]) return;
    event.preventDefault();
    bringToFront(w, false);
    const rect = card.getBoundingClientRect();
    const layerRect = widgetsLayer.getBoundingClientRect();
    const step = event.shiftKey ? 25 : 10;
    moveWidgetTo(
      w,
      rect.left - layerRect.left + directions[event.key][0] * step,
      rect.top - layerRect.top + directions[event.key][1] * step,
      true
    );
  });

  // 초기 상태 적용
  setWidgetSize(w, w.size, false);
  applyWidgetPreferences(w, false);
  if (w.moved && !isMobileLayout()) {
    moveWidgetTo(w, w.x, w.y, false);
  }

  if (options.focus) {
    bringToFront(w, false);
  }

  return w;
}

function removeWidget(widgetId) {
  if (widgets.length <= 1) return;
  const idx = widgets.findIndex(w => w.id === widgetId);
  if (idx === -1) return;
  const [removed] = widgets.splice(idx, 1);
  removed.el.remove();

  if (activeWidgetId === widgetId) {
    activeWidgetId = widgets[widgets.length - 1].id;
  }

  if (pipMode && pipMode.type === "single" && pipMode.widgetId === widgetId) {
    if (document.pictureInPictureElement === video) {
      pipMode = { type: "single", widgetId: widgets[0].id };
    } else {
      pipMode = null;
    }
  } else if (pipMode && pipMode.type === "all" && widgets.length < 2) {
    pipMode = { type: "single", widgetId: widgets[0].id };
  }

  workspaceStatus.textContent = "";
  syncWorkspaceUI();
  saveWidgets();
  drawPiP(new Date());
}

function addNewWidget() {
  if (widgets.length >= MAX_WIDGETS) {
    workspaceStatus.textContent = `위젯은 최대 ${MAX_WIDGETS}개까지 띄울 수 있습니다.`;
    return;
  }
  workspaceStatus.textContent = "";

  const baseWidget = widgets.find(w => w.id === activeWidgetId) || widgets[widgets.length - 1];
  const wasSingleUnmoved = widgets.length === 1 && !widgets[0].moved;

  const created = createWidget({
    face: "digital",
    format: baseWidget ? baseWidget.format : "24",
    size: 100,
    timezone: "local",
    compact: false,
    moved: false,
    x: null,
    y: null,
    z: maxZ + 1,
  }, { focus: true });

  syncWorkspaceUI();

  if (isMobileLayout()) {
    created.el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } else if (wasSingleUnmoved) {
    // 첫 번째 위젯이 중앙에 있을 때 두 번째 위젯을 추가하면 나란히 자동 배치한다.
    arrangeWidgets(false);
    bringToFront(created, false);
  } else if (baseWidget) {
    const baseRect = baseWidget.el.getBoundingClientRect();
    const layerRect = widgetsLayer.getBoundingClientRect();
    const baseX = baseRect.left - layerRect.left;
    const baseY = baseRect.top - layerRect.top;
    const maxX = Math.max(12, widgetsLayer.clientWidth - created.el.offsetWidth - 12);
    let targetX = baseX + 40;
    let targetY = baseY + 36;
    if (targetX > maxX) targetX = 24 + ((widgets.length - 1) % 3) * 32;
    moveWidgetTo(created, targetX, targetY, false);
  }

  saveWidgets();
}

function updateSingleClock(w, now) {
  const t = getDisplayStrings(now, w);
  w.els.period.textContent = t.suffix;

  // 1. 플립 시계
  [t.hourText, t.minText, t.secText].forEach((text, i) => {
    const tile = w.els.tiles[i];
    if (tile.firstElementChild.textContent !== text) {
      tile.classList.remove("flip");
      void tile.offsetWidth;
      tile.firstElementChild.textContent = text;
      tile.classList.add("flip");
    }
  });

  // 2~4. 아날로그 계열 (원형, 스퀘어, 로마)
  const hourDeg = ((t.hours24 % 12) + t.minutes / 60 + t.seconds / 3600) * 30;
  const minuteDeg = (t.minutes + t.seconds / 60) * 6;
  const secondDeg = t.seconds * 6;
  const hourRot = `rotate(${hourDeg.toFixed(2)} 110 110)`;
  const minuteRot = `rotate(${minuteDeg.toFixed(2)} 110 110)`;
  const secondRot = `rotate(${secondDeg.toFixed(2)} 110 110)`;

  [w.els.analogHands, w.els.squareHands, w.els.romanHands].forEach(hands => {
    hands.hour.setAttribute("transform", hourRot);
    hands.minute.setAttribute("transform", minuteRot);
    hands.second.setAttribute("transform", secondRot);
  });

  // 5. 원형 링 시계
  const hourRatio = t.is12h
    ? ((t.hours24 % 12) + t.minutes / 60) / 12
    : (t.hours24 + t.minutes / 60) / 24;
  setRingProgress(w.els.radial.hours, RING_CIRC.hours, hourRatio);
  setRingProgress(w.els.radial.minutes, RING_CIRC.minutes, (t.minutes + t.seconds / 60) / 60);
  setRingProgress(w.els.radial.seconds, RING_CIRC.seconds, t.seconds / 60);
  w.els.radial.hm.textContent = `${t.hourText}:${t.minText}`;
  w.els.radial.sec.textContent = `${t.secText} SEC`;

  // 6. 네온 디지털 시계
  w.els.neon.hours.textContent = t.hourText;
  w.els.neon.minutes.textContent = t.minText;
  w.els.neon.seconds.textContent = t.secText;
  w.els.neon.progress.style.width = `${(t.seconds / 60) * 100}%`;

  w.els.accessibleTime.textContent = `${t.suffix} ${t.hour}시 ${t.minutes}분 ${t.seconds}초`.trim();
  w.els.accessibleTime.dateTime = now.toISOString();

  const dateKey = `${w.timezone}|${Math.floor(now.getTime() / 60000)}`;
  if (w.lastDateKey !== dateKey) {
    w.lastDateKey = dateKey;
    w.els.date.textContent = formatKoreanDate(now, w.timezone);
  }
}

/* ===== 바탕화면 위젯 (Picture-in-Picture) 캔버스 렌더링 ===== */

function drawRoundedRectPath(context, x, y, w, h, r) {
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + w, y, x + w, y + h, r);
  context.arcTo(x + w, y + h, x, y + h, r);
  context.arcTo(x, y + h, x, y, r);
  context.arcTo(x, y, x + w, y, r);
  context.closePath();
}

function drawWidgetHand(cx, cy, angleRad, length, tail, width, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.beginPath();
  ctx.moveTo(0, tail);
  ctx.lineTo(0, -length);
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function drawClockInVirtualSpace(w, now, badgeText) {
  const t = getDisplayStrings(now, w);
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const cx = 320;
  const hasTopBadge = Boolean(badgeText);
  const cy = t.suffix ? (hasTopBadge ? 174 : 164) : (hasTopBadge ? 190 : 180);
  const hourAngle = ((t.hours24 % 12) + t.minutes / 60 + t.seconds / 3600) * (Math.PI / 6);
  const minuteAngle = (t.minutes + t.seconds / 60) * (Math.PI / 30);
  const secondAngle = t.seconds * (Math.PI / 30);

  if (hasTopBadge) {
    ctx.fillStyle = "#9fb3cc";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(badgeText, cx, 30);
  }

  if (w.face === "analog") {
    const r = hasTopBadge ? 116 : 126;
    const scale = r / 126;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 126, 0, Math.PI * 2);
    ctx.fillStyle = "#f9fafb";
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#293747";
    ctx.stroke();

    for (let i = 0; i < 60; i++) {
      const isHour = i % 5 === 0;
      const rad = (i * Math.PI) / 30;
      const r1 = isHour ? 104 : 110;
      const r2 = 115;
      ctx.beginPath();
      ctx.moveTo(r1 * Math.sin(rad), -r1 * Math.cos(rad));
      ctx.lineTo(r2 * Math.sin(rad), -r2 * Math.cos(rad));
      ctx.strokeStyle = isHour ? "#526579" : "#b5c1cd";
      ctx.lineWidth = isHour ? 3 : 1.3;
      ctx.stroke();
    }

    ctx.fillStyle = "#293747";
    ctx.font = "bold 22px sans-serif";
    [["12", 0, -88], ["3", 88, 0], ["6", 0, 88], ["9", -88, 0]].forEach(([n, x, y]) => {
      ctx.fillText(n, x, y);
    });

    drawWidgetHand(0, 0, hourAngle, 62, 12, 7, "#293747");
    drawWidgetHand(0, 0, minuteAngle, 88, 14, 5, "#293747");
    drawWidgetHand(0, 0, secondAngle, 98, 20, 2.5, "#d58968");
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = "#d58968";
    ctx.fill();
    ctx.restore();
  } else if (w.face === "square") {
    const scale = hasTopBadge ? 0.92 : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    const sizeBox = 246;
    drawRoundedRectPath(ctx, -sizeBox / 2, -sizeBox / 2, sizeBox, sizeBox, 52);
    ctx.fillStyle = "#2b3648";
    ctx.fill();
    drawRoundedRectPath(ctx, -114, -114, 228, 228, 44);
    ctx.fillStyle = "#17202c";
    ctx.fill();

    for (let i = 0; i < 12; i++) {
      const isCardinal = i % 3 === 0;
      const rad = (i * Math.PI) / 6;
      const r1 = isCardinal ? 82 : 90;
      const r2 = 100;
      ctx.beginPath();
      ctx.moveTo(r1 * Math.sin(rad), -r1 * Math.cos(rad));
      ctx.lineTo(r2 * Math.sin(rad), -r2 * Math.cos(rad));
      ctx.strokeStyle = isCardinal ? "#f5f3ee" : "#8a9bb1";
      ctx.lineWidth = isCardinal ? 5 : 3;
      ctx.lineCap = "round";
      ctx.stroke();
    }

    drawWidgetHand(0, 0, hourAngle, 64, 10, 7.5, "#f5f3ee");
    drawWidgetHand(0, 0, minuteAngle, 90, 12, 4.5, "#dbe3ee");
    drawWidgetHand(0, 0, secondAngle, 98, 22, 2.5, "#f08a4b");
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = "#f08a4b";
    ctx.fill();
    ctx.restore();
  } else if (w.face === "roman") {
    const scale = hasTopBadge ? 0.92 : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 126, 0, Math.PI * 2);
    ctx.fillStyle = "#f5ecd9";
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#a6804d";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 113, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#8d785b";
    ctx.stroke();

    ctx.fillStyle = "#3a2c1e";
    ctx.font = 'bold 17px Georgia, "Times New Roman", serif';
    ROMAN_NUMERALS.forEach((label, i) => {
      const rad = (i * Math.PI) / 6;
      ctx.fillText(label, 90 * Math.sin(rad), -90 * Math.cos(rad));
    });

    drawWidgetHand(0, 0, hourAngle, 62, 12, 6, "#2e2217");
    drawWidgetHand(0, 0, minuteAngle, 86, 14, 4, "#2e2217");
    drawWidgetHand(0, 0, secondAngle, 96, 20, 2, "#a64730");
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = "#b48d53";
    ctx.fill();
    ctx.restore();
  } else if (w.face === "radial") {
    const scale = hasTopBadge ? 0.92 : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 128, 0, Math.PI * 2);
    ctx.fillStyle = "#162133";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#2c3e59";
    ctx.stroke();

    const hourRatio = t.is12h
      ? ((t.hours24 % 12) + t.minutes / 60) / 12
      : (t.hours24 + t.minutes / 60) / 24;
    const minRatio = (t.minutes + t.seconds / 60) / 60;
    const secRatio = t.seconds / 60;

    [
      [108, secRatio, "#e58c68"],
      [90, minRatio, "#60a5fa"],
      [72, hourRatio, "#5eead4"],
    ].forEach(([radius, ratio, color]) => {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.strokeStyle = "#24344d";
      ctx.lineWidth = 10;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + Math.max(0.01, ratio) * Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.stroke();
    });

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 42px sans-serif";
    ctx.fillText(`${t.hourText}:${t.minText}`, 0, -7);
    ctx.fillStyle = "#e58c68";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(`${t.secText} SEC`, 0, 29);
    ctx.restore();
  } else if (w.face === "neon") {
    const boxY = hasTopBadge ? 64 : 58;
    const boxH = 224;
    drawRoundedRectPath(ctx, 36, boxY, 568, boxH, 22);
    ctx.fillStyle = "#0b1220";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#263a57";
    ctx.stroke();

    const mainText = `${t.hourText}:${t.minText}`;
    const secPart = `:${t.secText}`;

    ctx.font = "bold 116px sans-serif";
    const mainWidth = ctx.measureText(mainText).width;
    ctx.font = "bold 54px sans-serif";
    const secWidth = ctx.measureText(secPart).width;
    const totalWidth = mainWidth + 6 + secWidth;
    const startX = cx - totalWidth / 2;

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const baselineY = boxY + 138;

    ctx.font = "bold 116px sans-serif";
    ctx.fillStyle = "#7ef4ff";
    ctx.shadowColor = "#38d9f5";
    ctx.shadowBlur = 18;
    ctx.fillText(mainText, startX, baselineY);

    ctx.font = "bold 54px sans-serif";
    ctx.fillStyle = "#ff9482";
    ctx.shadowColor = "#f9735b";
    ctx.shadowBlur = 14;
    ctx.fillText(secPart, startX + mainWidth + 6, baselineY);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowBlur = 0;

    const barY = boxY + 184;
    drawRoundedRectPath(ctx, 74, barY, 492, 8, 4);
    ctx.fillStyle = "#1b2c46";
    ctx.fill();
    const fillWidth = Math.max(8, (t.seconds / 60) * 492);
    drawRoundedRectPath(ctx, 74, barY, fillWidth, 8, 4);
    ctx.fillStyle = "#5eead4";
    ctx.fill();
  } else {
    // 기본 플립 시계: 시·분 타일은 크게, 초 타일은 작게
    const mainW = 194;
    const mainH = 188;
    const secW = 104;
    const secH = 102;
    const mainGap = 28;
    const secGap = 20;
    const totalW = mainW + mainGap + mainW + secGap + secW;
    const startX = (640 - totalW) / 2;
    const mainY = t.suffix ? (hasTopBadge ? 78 : 68) : (hasTopBadge ? 96 : 86);
    const secY = mainY + mainH - secH;

    const hourX = startX;
    const minX = hourX + mainW + mainGap;
    const secX = minX + mainW + secGap;

    [
      { x: hourX, y: mainY, w: mainW, h: mainH, text: t.hourText, font: "bold 110px sans-serif", r: 18 },
      { x: minX, y: mainY, w: mainW, h: mainH, text: t.minText, font: "bold 110px sans-serif", r: 18 },
      { x: secX, y: secY, w: secW, h: secH, text: t.secText, font: "bold 52px sans-serif", r: 12 },
    ].forEach(tile => {
      drawRoundedRectPath(ctx, tile.x, tile.y, tile.w, tile.h, tile.r);
      ctx.fillStyle = "#222c3b";
      ctx.fill();
      ctx.fillStyle = "#f8f6f1";
      ctx.font = tile.font;
      ctx.fillText(tile.text, tile.x + tile.w / 2, tile.y + tile.h / 2 + 3);
      ctx.fillStyle = "#090f1a99";
      ctx.fillRect(tile.x, tile.y + tile.h / 2, tile.w, 2);
    });

    ctx.fillStyle = "#9ca8b4";
    ctx.font = "bold 66px sans-serif";
    ctx.fillText(":", hourX + mainW + mainGap / 2, mainY + mainH / 2 - 4);
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(":", minX + mainW + secGap / 2, secY + secH / 2 - 3);
  }

  if (t.suffix) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#f8f6f1";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(t.suffix, cx, 330);
  }
}

function drawWidgetPanel(w, now, x, y, width, height, badgeText, framed) {
  ctx.save();
  if (framed) {
    drawRoundedRectPath(ctx, x, y, width, height, 14);
    ctx.fillStyle = "#17253b";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#314666";
    ctx.stroke();
    ctx.clip();
  } else {
    ctx.fillStyle = "#17253b";
    ctx.fillRect(x, y, width, height);
  }

  const scale = Math.min(width / 640, height / 360);
  const offsetX = x + (width - 640 * scale) / 2;
  const offsetY = y + (height - 360 * scale) / 2;
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);
  drawClockInVirtualSpace(w, now, badgeText);
  ctx.restore();
}

function drawPiP(now) {
  if (!ctx || !pipMode) return;
  ctx.save();
  ctx.fillStyle = "#101a2c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (pipMode.type === "single") {
    const target = widgets.find(w => w.id === pipMode.widgetId) || widgets[0];
    if (target) {
      const tzInfo = TIMEZONE_META[target.timezone] || TIMEZONE_META.local;
      const badge = target.timezone !== "local" ? tzInfo.heading : "";
      drawWidgetPanel(target, now, 0, 0, canvas.width, canvas.height, badge, false);
    }
  } else if (pipMode.type === "all") {
    const count = widgets.length;
    const cols = count <= 1 ? 1 : (count <= 4 ? 2 : 3);
    const rows = Math.ceil(count / cols);
    const pad = 10;
    const gap = 10;
    const cellW = (canvas.width - pad * 2 - gap * (cols - 1)) / cols;
    const cellH = (canvas.height - pad * 2 - gap * (rows - 1)) / rows;

    widgets.forEach((w, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const px = pad + col * (cellW + gap);
      const py = pad + row * (cellH + gap);
      const tzInfo = TIMEZONE_META[w.timezone] || TIMEZONE_META.local;
      const badge = `#${idx + 1} · ${tzInfo.short}`;
      drawWidgetPanel(w, now, px, py, cellW, cellH, badge, true);
    });
  }

  ctx.restore();
}

async function openPiP(nextMode, statusTarget) {
  try {
    if (!document.pictureInPictureEnabled || !canvas.captureStream || !video.requestPictureInPicture) {
      throw new Error("unsupported");
    }
    pipMode = nextMode;
    drawPiP(new Date());

    if (document.pictureInPictureElement !== video) {
      video.srcObject = canvas.captureStream(5);
      await video.play();
      await video.requestPictureInPicture();
    }
    statusTarget.textContent = nextMode.type === "all"
      ? `전체 시계 위젯(${widgets.length}개)이 바탕화면 위젯으로 열렸습니다.`
      : "시계 위젯이 열렸습니다.";
    updatePipButtonsUI();
  } catch (_) {
    pipMode = null;
    updatePipButtonsUI();
    statusTarget.textContent = "이 브라우저에서는 위젯을 열 수 없습니다. 데스크톱 Chrome 또는 Edge에서 다시 시도해 주세요.";
  }
}

async function toggleSinglePiP(w) {
  const isSameOpen =
    document.pictureInPictureElement === video &&
    pipMode &&
    pipMode.type === "single" &&
    pipMode.widgetId === w.id;

  if (isSameOpen) {
    try {
      await document.exitPictureInPicture();
    } catch (_) {}
    return;
  }
  widgets.forEach(item => {
    item.els.status.textContent = "";
  });
  workspaceStatus.textContent = "";
  await openPiP({ type: "single", widgetId: w.id }, w.els.status);
}

async function toggleAllPiP() {
  const isAllOpen =
    document.pictureInPictureElement === video &&
    pipMode &&
    pipMode.type === "all";

  if (isAllOpen) {
    try {
      await document.exitPictureInPicture();
    } catch (_) {}
    return;
  }
  widgets.forEach(item => {
    item.els.status.textContent = "";
  });
  await openPiP({ type: "all" }, workspaceStatus);
}

video.addEventListener("leavepictureinpicture", () => {
  if (pipMode && pipMode.type === "single") {
    const target = widgets.find(w => w.id === pipMode.widgetId);
    if (target) target.els.status.textContent = "시계 위젯이 닫혔습니다.";
  } else {
    workspaceStatus.textContent = "전체 시계 위젯이 닫혔습니다.";
  }
  pipMode = null;
  if (video.srcObject) video.srcObject.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  updatePipButtonsUI();
});

function updateAllClocks() {
  const now = new Date();
  widgets.forEach(w => updateSingleClock(w, now));
  if (document.pictureInPictureElement === video && pipMode) {
    try {
      drawPiP(now);
    } catch (_) {}
  }
}

/* ===== 초기화 및 전역 이벤트 ===== */

addWidgetButton.addEventListener("click", addNewWidget);
arrangeWidgetsButton.addEventListener("click", () => arrangeWidgets(true));
allPipButton.addEventListener("click", toggleAllPiP);

const initialConfigs = loadInitialConfigs();
initialConfigs.forEach(cfg => createWidget(cfg));
if (widgets.length > 0) {
  activeWidgetId = widgets[widgets.length - 1].id;
}
syncWorkspaceUI();
if (!isMobileLayout() && widgets.length > 1 && widgets.filter(w => !w.moved).length > 1) {
  arrangeWidgets(false);
}
updateAllClocks();
setInterval(updateAllClocks, 250);

window.addEventListener("resize", () => {
  if (isMobileLayout()) {
    updateLayerHeight();
    return;
  }
  if (widgets.length > 1 && widgets.filter(w => !w.moved).length > 1) {
    arrangeWidgets(false);
    return;
  }
  widgets.forEach(w => {
    if (w.moved && Number.isFinite(w.x) && Number.isFinite(w.y)) {
      moveWidgetTo(w, w.x, w.y, false);
    }
  });
  updateLayerHeight();
});
