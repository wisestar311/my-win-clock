"use strict";

const VALID_FACES = ["digital", "analog", "square", "roman", "radial", "neon"];
const ROMAN_NUMERALS = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_WIDGETS = 6;
const MOBILE_BREAKPOINT = 760;
const WIDGETS_STORAGE_KEY = "my-clock-widgets-v1";
const LAYOUT_STORAGE_KEY = "my-clock-widget-layout";
const MEMO_DATA_KEY = "mymemo_data_v1";
const DEFAULT_PAIRED_LAYOUT = [
  { id: "main-clock", type: "clock" },
  { id: "pinned-notes", type: "pinned" },
];

const params = new URLSearchParams(window.location.search);
const isPairedPage = params.get("widgets") === "both";
const isCompactClock = params.get("widget") === "clock";
const clockId = isCompactClock ? params.get("clock") : null;
const isCustomCompactClock = Boolean(clockId && /^[\w-]{1,64}$/.test(clockId));
const compactClockKey = isCustomCompactClock ? `my-clock-${clockId}` : "my-clock";

const TIMEZONE_META = {
  local: { heading: "LOCAL TIME", short: "로컬" },
  "Asia/Seoul": { heading: "서울 · KST", short: "서울" },
  "Asia/Tokyo": { heading: "도쿄 · JST", short: "도쿄" },
  "America/New_York": { heading: "뉴욕 · US EAST", short: "뉴욕" },
  "America/Los_Angeles": { heading: "LA · US WEST", short: "LA" },
  "Europe/London": { heading: "런던 · UK", short: "런던" },
  "Europe/Paris": { heading: "파리", short: "파리" },
  "Australia/Sydney": { heading: "시드니", short: "시드니" },
  UTC: { heading: "UTC · 협정세계시", short: "UTC" },
};

const RING_CIRC = {
  hours: 2 * Math.PI * 58,
  minutes: 2 * Math.PI * 72,
  seconds: 2 * Math.PI * 86,
};

const clockWorkspace = document.getElementById("clock-workspace");
const widgetsLayer = document.getElementById("widgets-layer");
const widgetTemplate = document.getElementById("clock-widget-template");
const addWidgetButton = document.getElementById("add-widget");
const arrangeWidgetsButton = document.getElementById("arrange-widgets");
const allPipButton = document.getElementById("all-pip-widget");
const widgetCountEl = document.getElementById("widget-count");
const workspaceStatus = document.getElementById("workspace-status");
const pairedLink = document.getElementById("paired-open");
const pairedWorkspace = document.getElementById("paired-workspace");
const pairedButton = document.getElementById("paired-float");
const pairedStatus = document.getElementById("paired-status");
const pairedMount = document.getElementById("paired-mount");
const pairedTemplate = document.getElementById("paired-views");
const documentPiP = window.documentPictureInPicture;
let openingPair = false;

const canvas = document.createElement("canvas");
canvas.width = 720;
canvas.height = 405;
const ctx = canvas.getContext("2d");
const video = document.createElement("video");
video.muted = true;
video.playsInline = true;

const timeFormatterCache = new Map();
const dateFormatterCache = new Map();
const widgetPopups = new Map();

const widgets = [];
let nextWidgetSeq = 1;
let maxZ = 10;
let activeWidgetId = null;
let pipMode = null; // null | { type: "single", widgetId: string } | { type: "all" }

function createUniqueId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadWidgetLayout(fallback = DEFAULT_PAIRED_LAYOUT) {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY));
    if (Array.isArray(saved)) {
      return saved.filter(
        entry =>
          entry &&
          typeof entry.id === "string" &&
          (["clock", "pinned"].includes(entry.type) ||
            (typeof entry.type === "string" && entry.type.startsWith("note:")))
      );
    }
  } catch (_) {}
  return fallback;
}

function availableNotes() {
  // my-memo는 같은 GitHub Pages 출처에서 메모를 저장하고 ?widget=<id>로 개별 메모를 연다.
  try {
    const stored = JSON.parse(localStorage.getItem(MEMO_DATA_KEY));
    return Object.values((stored && stored.notes) || {})
      .filter(note => note && typeof note.id === "string" && !note.deleted)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (_) {
    return [];
  }
}

function getPairedWidgetUrl(entry) {
  const isClock = entry.type === "clock";
  const isFileProtocol = window.location.protocol === "file:";
  const path = isClock
    ? (isFileProtocol ? "index.html" : "./")
    : (isFileProtocol ? "../my-memo/index.html" : "../my-memo/");
  const url = new URL(path, window.location.href);
  url.searchParams.set(
    "widget",
    isClock ? "clock" : entry.type === "pinned" ? "pinned" : entry.type.slice(5)
  );
  if (isClock && entry.id !== "main-clock") url.searchParams.set("clock", entry.id);
  return url.href;
}

function openWidgetPopup(entry, position, status) {
  let popup = widgetPopups.get(entry.id);
  if (!popup || popup.closed) {
    const left = window.screenX + 24 + (position % 3) * 430;
    const top = window.screenY + 64 + Math.floor(position / 3) * 56;
    const height = entry.type === "clock" ? 300 : 440;
    // 사용자 클릭마다 팝업을 하나 열어 각 위젯 창을 독립적으로 유지한다.
    popup = window.open(
      getPairedWidgetUrl(entry),
      `my-win-clock-widget-${entry.id}`,
      `popup,width=410,height=${height},left=${left},top=${top}`
    );
    if (popup) widgetPopups.set(entry.id, popup);
  }
  if (popup) {
    status.textContent = "";
    popup.focus();
  } else {
    status.textContent = "별도 창이 차단됐습니다. 주소창에서 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.";
  }
}

function createPairedViews(doc, floatingWindow = null) {
  const views = doc.importNode(pairedTemplate.content, true);
  const grid = views.querySelector(".paired-views");
  const choice = views.querySelector("#widget-choice");
  const add = views.querySelector("#widget-add");
  const count = views.querySelector('[data-role="paired-widget-count"]');
  const defaults = views.querySelector('[data-role="widget-defaults"]');
  const enlarge = views.querySelector('[data-role="widget-enlarge"]');
  const empty = views.querySelector(".widget-empty");
  const launchStatus = views.querySelector('[data-role="paired-launch-status"]');
  const panels = new Map();
  let layout = loadWidgetLayout();

  function missingDefaults(entries) {
    return DEFAULT_PAIRED_LAYOUT.filter(({ type }) => !entries.some(entry =>
      entry.type === type || (type === "pinned" && entry.type.startsWith("note:"))
    ));
  }

  function choices() {
    const previous = choice.value;
    const existing = new Set(layout.map(entry => entry.type));
    const options = [
      ["clock", "시계"],
      ["pinned", "고정 포스트잇"],
      ...availableNotes().map(note => [`note:${note.id}`, note.title || "제목 없는 포스트잇"]),
    ];
    choice.replaceChildren();
    for (const [value, name] of options) {
      if (value !== "clock" && existing.has(value)) continue;
      const option = doc.createElement("option");
      option.value = value;
      option.textContent = name;
      choice.append(option);
    }
    if ([...choice.options].some(option => option.value === previous)) {
      choice.value = previous;
    }
    empty.hidden = layout.length > 0;
    count.textContent = `위젯 ${layout.length}개`;
    defaults.hidden = !missingDefaults(layout).length;
  }

  function render() {
    const ids = new Set(layout.map(entry => entry.id));
    for (const [id, panel] of panels) {
      if (ids.has(id)) continue;
      panel.remove();
      panels.delete(id);
    }
    for (const entry of layout) {
      if (!panels.has(entry.id)) addPanel(entry);
    }
    choices();
  }

  async function updateLayout(change) {
    const update = () => {
      layout = change(loadWidgetLayout(layout));
      try {
        localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
      } catch (_) {}
      render();
    };

    if (navigator.locks) {
      await navigator.locks.request(LAYOUT_STORAGE_KEY, update);
    } else {
      update();
    }
  }

  function addPanel(entry) {
    const isClock = entry.type === "clock";
    const name = isClock ? "시계" : entry.type === "pinned" ? "고정 포스트잇" : "포스트잇";
    const panel = doc.createElement("section");
    panel.className = "widget-panel";
    panel.classList.toggle("widget-panel-clock", isClock);
    const header = doc.createElement("div");
    header.className = "widget-panel-header";
    const label = doc.createElement("h2");
    label.textContent = name;
    const actions = doc.createElement("div");
    actions.className = "widget-panel-actions";
    const open = doc.createElement("button");
    open.type = "button";
    open.textContent = "별도 창";
    open.setAttribute("aria-label", `${name} 위젯을 별도 창에 열기`);
    open.addEventListener("click", () => {
      const position = layout.findIndex(item => item.id === entry.id);
      openWidgetPopup(entry, position, launchStatus);
    });
    const remove = doc.createElement("button");
    remove.type = "button";
    remove.textContent = "제거";
    remove.setAttribute("aria-label", `${name} 위젯 제거`);
    remove.addEventListener("click", async () => {
      await updateLayout(latest => latest.filter(item => item.id !== entry.id));
      add.focus();
    });
    actions.append(open, remove);
    header.append(label, actions);
    const frame = doc.createElement("iframe");
    frame.title = name;
    frame.src = getPairedWidgetUrl(entry);
    panel.append(header, frame);
    grid.append(panel);
    panels.set(entry.id, panel);
  }

  render();
  function refreshChoices() {
    layout = loadWidgetLayout(layout);
    render();
  }
  choice.addEventListener("focus", refreshChoices);
  choice.addEventListener("pointerdown", refreshChoices);
  add.addEventListener("click", () => {
    const type = choice.value;
    if (!type) return;
    updateLayout(latest => {
      if (type !== "clock" && latest.some(entry => entry.type === type)) return latest;
      return [...latest, { id: createUniqueId(), type }];
    });
  });
  defaults.addEventListener("click", async () => {
    await updateLayout(latest => [...latest, ...missingDefaults(latest)]);
    add.focus();
  });
  if (floatingWindow && typeof floatingWindow.resizeTo === "function") {
    enlarge.hidden = false;
    enlarge.addEventListener("click", () => floatingWindow.resizeTo(600, 720));
  }
  return views;
}

async function openPairedWindow() {
  if (!documentPiP) {
    if (!isPairedPage && pairedLink) window.location.assign(pairedLink.href);
    return;
  }
  if (documentPiP.window) {
    documentPiP.window.focus();
    return;
  }
  if (openingPair) return;
  openingPair = true;
  let pairedWindow;
  try {
    pairedWindow = await documentPiP.requestWindow({
      width: 600,
      height: 720,
      preferInitialWindowPlacement: true,
    });
    const doc = pairedWindow.document;
    doc.title = "시계와 포스트잇";
    doc.documentElement.lang = "ko";
    doc.body.className = "paired-window paired-floating";
    const stylesheet = doc.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = document.querySelector('link[rel="stylesheet"]').href;
    doc.head.append(stylesheet);
    doc.body.append(createPairedViews(doc, pairedWindow));
    pairedWindow.addEventListener(
      "pagehide",
      () => {
        if (isPairedPage) {
          pairedMount.replaceChildren(createPairedViews(document));
          pairedStatus.textContent = "";
        } else {
          workspaceStatus.textContent = "시계와 포스트잇 창이 닫혔습니다.";
        }
      },
      { once: true }
    );
    if (isPairedPage) {
      pairedMount.replaceChildren();
      pairedStatus.textContent = "시계와 포스트잇을 항상 위에 띄웠습니다.";
    } else {
      workspaceStatus.textContent = "시계와 포스트잇을 함께 열었습니다.";
    }
  } catch (_) {
    if (pairedWindow) pairedWindow.close();
    if (isPairedPage) {
      pairedStatus.textContent = "항상 위에 띄울 수 없어 이 화면에 함께 표시합니다.";
    } else if (pairedLink) {
      window.location.assign(pairedLink.href);
    }
  } finally {
    openingPair = false;
  }
}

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

function loadCompactClockConfig() {
  let primary = null;
  try {
    const saved = JSON.parse(localStorage.getItem(WIDGETS_STORAGE_KEY));
    if (Array.isArray(saved) && saved.length > 0) {
      primary = sanitizeConfig(saved[0]);
    }
  } catch (_) {}

  const raw = {
    face: primary ? primary.face : "digital",
    format: primary ? primary.format : "24",
    timezone: primary ? primary.timezone : "local",
    size: 100,
    compact: false,
    moved: false,
  };

  try {
    const savedFormat =
      localStorage.getItem(`${compactClockKey}-format`) ||
      localStorage.getItem("my-clock-format");
    if (savedFormat === "12" || savedFormat === "24") raw.format = savedFormat;

    const savedFace =
      localStorage.getItem(`${compactClockKey}-face`) ||
      localStorage.getItem("my-clock-face");
    if (VALID_FACES.includes(savedFace)) raw.face = savedFace;

    const savedTz =
      localStorage.getItem(`${compactClockKey}-timezone`) ||
      localStorage.getItem("my-clock-timezone");
    if (savedTz && TIMEZONE_META[savedTz]) raw.timezone = savedTz;
  } catch (_) {}

  return sanitizeConfig(raw);
}

function saveCompactClockPreferences(w) {
  if (!w) return;
  try {
    localStorage.setItem(`${compactClockKey}-format`, w.format);
    localStorage.setItem(`${compactClockKey}-face`, w.face);
    localStorage.setItem(`${compactClockKey}-timezone`, w.timezone);
    if (!isCustomCompactClock) {
      const saved = JSON.parse(localStorage.getItem(WIDGETS_STORAGE_KEY));
      if (Array.isArray(saved) && saved.length > 0) {
        saved[0] = { ...saved[0], face: w.face, format: w.format, timezone: w.timezone };
        localStorage.setItem(WIDGETS_STORAGE_KEY, JSON.stringify(saved));
      }
    }
  } catch (_) {}
}

function loadInitialConfigs() {
  if (isCompactClock) {
    return [loadCompactClockConfig()];
  }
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
    const savedTz = localStorage.getItem("my-clock-timezone");
    if (savedTz && TIMEZONE_META[savedTz]) legacy.timezone = savedTz;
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
  if (isCompactClock) {
    saveCompactClockPreferences(widgets[0]);
    return;
  }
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
    if (widgets[0]) {
      localStorage.setItem("my-clock-format", widgets[0].format);
      localStorage.setItem("my-clock-face", widgets[0].face);
      localStorage.setItem("my-clock-timezone", widgets[0].timezone);
    }
  } catch (_) {}
}

function updateLayerHeight() {
  if (isCompactClock || isMobileLayout()) {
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
  if (isCompactClock || isMobileLayout()) return;
  const maxX = Math.max(12, widgetsLayer.clientWidth - w.el.offsetWidth - 12);
  const clampedX = Math.round(Math.max(12, Math.min(maxX, x)));
  const clampedY = Math.round(Math.max(8, y));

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
  const amount = isCompactClock ? 100 : Math.max(70, Math.min(150, Number(value) || 100));
  w.size = amount;
  w.els.sizeInput.value = String(amount);
  w.els.sizeValue.value = `${amount}%`;
  w.el.style.setProperty("--size", String(amount / 100));
  if (w.moved && !isCompactClock && !isMobileLayout()) {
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

function placeUnpositionedWidget(w) {
  const placed = widgets.filter(other => other.moved);
  const width = w.el.offsetWidth;
  const height = w.el.offsetHeight;
  const right = widgetsLayer.clientWidth - 12;
  const xs = [...new Set([24, ...placed.map(other => other.x + other.el.offsetWidth + 24)])]
    .filter(x => x + width <= right)
    .sort((a, b) => a - b);
  const ys = [...new Set([18, ...placed.map(other => other.y + other.el.offsetHeight + 24)])]
    .sort((a, b) => a - b);

  for (const y of ys) {
    const x = xs.find(left => placed.every(other =>
      left + width + 24 <= other.x || other.x + other.el.offsetWidth + 24 <= left ||
      y + height + 24 <= other.y || other.y + other.el.offsetHeight + 24 <= y
    ));
    if (x !== undefined) {
      moveWidgetTo(w, x, y, false);
      return;
    }
  }
  moveWidgetTo(w, 12, ys[ys.length - 1], false);
}

function restoreDesktopLayout() {
  if (widgets.length > 1 && widgets.every(w => !w.moved)) {
    arrangeWidgets(false);
    return;
  }

  let adjusted = false;
  for (const w of widgets) {
    if (!w.moved) continue;
    const savedX = w.x;
    moveWidgetTo(w, savedX, w.y, false);
    adjusted ||= w.x !== savedX;
  }
  if (adjusted && widgets.some((w, index) => w.moved && widgets.slice(index + 1).some(other =>
    other.moved &&
    w.x < other.x + other.el.offsetWidth && w.x + w.el.offsetWidth > other.x &&
    w.y < other.y + other.el.offsetHeight && w.y + w.el.offsetHeight > other.y
  ))) {
    arrangeWidgets(false);
    return;
  }
  if (widgets.length > 1) {
    for (const w of widgets) {
      if (!w.moved) placeUnpositionedWidget(w);
    }
  }
  updateLayerHeight();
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
    moved: false,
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
  if (isCompactClock) {
    const settings = document.createElement("details");
    settings.className = "compact-settings";
    const toggle = document.createElement("summary");
    toggle.textContent = "설정";
    settings.append(
      toggle,
      card.querySelector(".controls"),
      card.querySelector(".face-picker-wrap"),
      w.els.status,
      w.els.date
    );
    card.append(settings);
    settings.addEventListener("keydown", event => {
      if (event.key !== "Escape" || !settings.open) return;
      settings.open = false;
      toggle.focus();
    });
  } else {
    card.addEventListener("pointerdown", () => bringToFront(w, true));
  }
  widgetsLayer.appendChild(card);
  widgets.push(w);

  // 이벤트 연결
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
    if (event.button !== 0 || isCompactClock || isMobileLayout()) return;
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
    if (isCompactClock || isMobileLayout()) return;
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
  w.moved = config.moved;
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
    if (document.pictureInPictureElement === video) {
      pipMode = { type: "single", widgetId: widgets[0].id };
    } else {
      pipMode = null;
    }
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
  } else {
    restoreDesktopLayout();
    created.el.scrollIntoView({ block: "nearest" });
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
    ctx.font = "bold 45px sans-serif";
    ctx.fillText(`${t.hourText}:${t.minText}`, 0, -7, 132);
    ctx.fillStyle = "#e58c68";
    ctx.font = "bold 13px sans-serif";
    ctx.fillText(`${t.secText} SEC`, 0, 29);
    ctx.restore();
  } else {
    const neon = w.face === "neon";
    const mainFont = "bold 164px system-ui";
    const secondsFont = "bold 76px system-ui";
    const primary = `${t.hourText}:${t.minText}`;
    const seconds = `:${t.secText}`;
    const baseline = cy + 66;
    const gap = 10;

    ctx.font = mainFont;
    const mainWidth = ctx.measureText(primary).width;
    ctx.font = secondsFont;
    const secondsWidth = ctx.measureText(seconds).width;
    const totalWidth = mainWidth + gap + secondsWidth;
    const scale = Math.min(1, 616 / totalWidth);

    ctx.save();
    ctx.translate(cx - totalWidth * scale / 2, baseline);
    ctx.scale(scale, scale);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = mainFont;
    ctx.fillStyle = neon ? "#7ef4ff" : "#f8f6f1";
    ctx.shadowColor = neon ? "#38d9f588" : "transparent";
    ctx.shadowBlur = neon ? 14 : 0;
    ctx.fillText(primary, 0, 0);
    ctx.font = secondsFont;
    ctx.fillStyle = neon ? "#ff9482" : "#b6c6da";
    ctx.shadowColor = neon ? "#f9735b88" : "transparent";
    ctx.fillText(seconds, mainWidth + gap, 0);
    ctx.restore();

    if (neon) {
      ctx.fillStyle = "#263a57";
      ctx.fillRect(16, baseline + 30, 608, 5);
      ctx.fillStyle = "#5eead4";
      ctx.fillRect(16, baseline + 30, (t.seconds / 60) * 608, 5);
    }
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
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#314666";
    ctx.stroke();
    ctx.clip();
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
    if (video.srcObject) {
      video.srcObject.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    }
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
  if (!isCompactClock && document.pictureInPictureElement === video && pipMode) {
    try {
      drawPiP(now);
    } catch (_) {}
  }
}

/* ===== 초기화 및 전역 이벤트 ===== */

for (const [position, entry] of DEFAULT_PAIRED_LAYOUT.entries()) {
  for (const link of document.querySelectorAll(`[data-launch-widget="${entry.id}"]`)) {
    const status = isPairedPage ? pairedStatus : workspaceStatus;
    link.href = getPairedWidgetUrl(entry);
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openWidgetPopup(entry, position, status);
    });
  }
}

if (isPairedPage) {
  document.body.classList.add("paired-window");
  document.title = "시계와 포스트잇";
  clockWorkspace.hidden = true;
  pairedWorkspace.hidden = false;
  pairedMount.append(createPairedViews(document));
  pairedButton.hidden = !documentPiP || window.top !== window.self;
  pairedButton.addEventListener("click", openPairedWindow);
} else {
  if (isCompactClock) {
    document.body.classList.add("clock-compact");
    document.title = "시계 위젯";
    if (window.top !== window.self) document.documentElement.classList.add("clock-embedded");
  } else {
    addWidgetButton.addEventListener("click", addNewWidget);
    arrangeWidgetsButton.addEventListener("click", () => arrangeWidgets(true));
    allPipButton.addEventListener("click", toggleAllPiP);

    if (documentPiP && window.top === window.self && pairedLink) {
      pairedLink.addEventListener("click", event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openPairedWindow();
      });
    }
  }

  const initialConfigs = loadInitialConfigs();
  initialConfigs.forEach(cfg => createWidget(cfg));
  if (widgets.length > 0) {
    activeWidgetId = widgets[widgets.length - 1].id;
  }
  syncWorkspaceUI();
  if (!isCompactClock && !isMobileLayout()) {
    restoreDesktopLayout();
  }
  updateAllClocks();
  setInterval(updateAllClocks, 250);

  window.addEventListener("storage", event => {
    if (widgets.length === 0) return;
    if (isCompactClock) {
      const watchKeys = [
        null,
        `${compactClockKey}-format`,
        `${compactClockKey}-face`,
        `${compactClockKey}-timezone`,
      ];
      if (!isCustomCompactClock) watchKeys.push(WIDGETS_STORAGE_KEY);
      if (!watchKeys.includes(event.key)) return;
      const next = loadCompactClockConfig();
      const target = widgets[0];
      target.format = next.format;
      target.face = next.face;
      target.timezone = next.timezone;
      applyWidgetPreferences(target, false);
      return;
    }

    if (![null, "my-clock-format", "my-clock-face", "my-clock-timezone"].includes(event.key)) {
      return;
    }
    const primary = widgets[0];
    try {
      const savedFormat = localStorage.getItem("my-clock-format");
      if (savedFormat === "12" || savedFormat === "24") primary.format = savedFormat;
      const savedFace = localStorage.getItem("my-clock-face");
      if (VALID_FACES.includes(savedFace)) primary.face = savedFace;
      const savedTz = localStorage.getItem("my-clock-timezone");
      if (savedTz && TIMEZONE_META[savedTz]) primary.timezone = savedTz;
    } catch (_) {}
    applyWidgetPreferences(primary, false);
  });

  if (!isCompactClock) {
    window.addEventListener("resize", () => {
      if (isMobileLayout()) {
        updateLayerHeight();
        return;
      }
      restoreDesktopLayout();
    });
  }
}
