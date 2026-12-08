"use strict";
const params = new URLSearchParams(window.location.search);
const isPairedPage = params.get("widgets") === "both";
const isCompactClock = params.get("widget") === "clock";
const card = document.getElementById("clock");
const handle = document.getElementById("drag-handle");
const size = document.getElementById("size");
const sizeValue = document.getElementById("size-value");
const storageKey = "my-clock-position";
const sizeKey = "my-clock-size";
const tiles = ["hours", "minutes", "seconds"].map(id => document.getElementById(id));
const accessibleTime = document.getElementById("accessible-time");
const date = document.getElementById("date");
const format = document.getElementById("format");
const face = document.getElementById("face");
const period = document.getElementById("period");
const widgetButton = document.getElementById("widget");
const widgetStatus = document.getElementById("widget-status");
const pairedLink = document.getElementById("paired-open");
const pairedButton = document.getElementById("paired-float");
const pairedStatus = document.getElementById("paired-status");
const pairedMount = document.getElementById("paired-mount");
const pairedTemplate = document.getElementById("paired-views");
const documentPiP = window.documentPictureInPicture;
const layoutKey = "my-clock-widget-layout";
const memoDataKey = "mymemo_data_v1";
const clockId = isCompactClock ? params.get("clock") : null;
const clockKey = clockId && /^[\w-]{1,64}$/.test(clockId) ? `my-clock-${clockId}` : "my-clock";
let openingPair = false;

function loadWidgetLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey));
    if (Array.isArray(saved)) {
      return saved.filter((entry) => entry && typeof entry.id === "string"
        && (["clock", "pinned"].includes(entry.type) || typeof entry.type === "string" && entry.type.startsWith("note:")));
    }
  } catch (_) {}
  return [{ id: "main-clock", type: "clock" }, { id: "pinned-notes", type: "pinned" }];
}

function availableNotes() {
  // my-memo는 같은 GitHub Pages 출처에서 메모를 저장하고 ?widget=<id>로 개별 메모를 연다.
  try {
    const stored = JSON.parse(localStorage.getItem(memoDataKey));
    return Object.values(stored?.notes || {}).filter((note) => note && typeof note.id === "string" && !note.deleted)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch (_) { return []; }
}

function createPairedViews(doc, floatingWindow = null) {
  const views = doc.importNode(pairedTemplate.content, true);
  const grid = views.querySelector(".paired-views");
  const choice = views.querySelector("#widget-choice");
  const add = views.querySelector("#widget-add");
  const count = views.querySelector("#widget-count");
  const defaults = views.querySelector("#widget-defaults");
  const enlarge = views.querySelector("#widget-enlarge");
  const empty = views.querySelector(".widget-empty");
  let layout = loadWidgetLayout();

  function missingDefaults() {
    const types = new Set(layout.map((entry) => entry.type));
    const missing = [];
    if (!types.has("clock")) missing.push("clock");
    if (![...types].some((type) => type === "pinned" || type.startsWith("note:"))) missing.push("pinned");
    return missing;
  }

  function choices() {
    const previous = choice.value;
    const existing = new Set(layout.map((entry) => entry.type));
    const options = [["clock", "시계"], ["pinned", "고정 포스트잇"],
      ...availableNotes().map((note) => [`note:${note.id}`, note.title || "제목 없는 포스트잇"])];
    choice.replaceChildren();
    for (const [value, name] of options) {
      if (value !== "clock" && existing.has(value)) continue;
      const option = doc.createElement("option");
      option.value = value;
      option.textContent = name;
      choice.append(option);
    }
    if ([...choice.options].some((option) => option.value === previous)) choice.value = previous;
    empty.hidden = layout.length > 0;
    count.textContent = `위젯 ${layout.length}개`;
    defaults.hidden = !missingDefaults().length;
  }

  function save() {
    try { localStorage.setItem(layoutKey, JSON.stringify(layout)); } catch (_) {}
    choices();
  }

  function addPanel(entry) {
    const isClock = entry.type === "clock";
    const url = new URL(isClock ? "./" : "../my-memo/", window.location.href);
    url.searchParams.set("widget", isClock ? "clock" : entry.type === "pinned" ? "pinned" : entry.type.slice(5));
    if (isClock && entry.id !== "main-clock") url.searchParams.set("clock", entry.id);
    const name = isClock ? "시계" : entry.type === "pinned" ? "고정 포스트잇" : "포스트잇";
    const panel = doc.createElement("section");
    panel.className = "widget-panel";
    const header = doc.createElement("div");
    header.className = "widget-panel-header";
    const label = doc.createElement("h2");
    label.textContent = name;
    const remove = doc.createElement("button");
    remove.type = "button";
    remove.textContent = "제거";
    remove.setAttribute("aria-label", `${name} 위젯 제거`);
    remove.addEventListener("click", () => {
      layout = layout.filter((item) => item.id !== entry.id);
      panel.remove();
      save();
      add.focus();
    });
    header.append(label, remove);
    const frame = doc.createElement("iframe");
    frame.title = name;
    frame.src = url.href;
    panel.append(header, frame);
    grid.append(panel);
  }

  function addType(type) {
    const entry = { id: crypto.randomUUID(), type };
    layout.push(entry);
    addPanel(entry);
  }

  for (const entry of layout) addPanel(entry);
  choices();
  choice.addEventListener("focus", choices);
  choice.addEventListener("pointerdown", choices);
  add.addEventListener("click", () => {
    if (!choice.value) return;
    addType(choice.value);
    save();
  });
  defaults.addEventListener("click", () => {
    for (const type of missingDefaults()) addType(type);
    save();
    add.focus();
  });
  if (floatingWindow && typeof floatingWindow.resizeTo === "function") {
    enlarge.hidden = false;
    enlarge.addEventListener("click", () => floatingWindow.resizeTo(600, 720));
  }
  return views;
}

async function openPairedWindow() {
  if (documentPiP.window) {
    documentPiP.window.focus();
    return;
  }
  if (openingPair) return;
  openingPair = true;
  let pairedWindow;
  try {
    pairedWindow = await documentPiP.requestWindow({
      width: 600, height: 720, preferInitialWindowPlacement: true,
    });
    const doc = pairedWindow.document;
    doc.title = "시계와 포스트잇";
    doc.documentElement.lang = "ko";
    doc.body.className = "paired-window paired-floating";
    const stylesheet = doc.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL("style.css", document.baseURI).href;
    doc.head.append(stylesheet);
    doc.body.append(createPairedViews(doc, pairedWindow));
    pairedWindow.addEventListener("pagehide", () => {
      if (isPairedPage) {
        pairedMount.replaceChildren(createPairedViews(document));
        pairedStatus.textContent = "";
      } else {
        widgetStatus.textContent = "시계와 포스트잇 창이 닫혔습니다.";
      }
    }, { once: true });
    if (isPairedPage) {
      pairedMount.replaceChildren();
      pairedStatus.textContent = "시계와 포스트잇을 항상 위에 띄웠습니다.";
    } else {
      widgetStatus.textContent = "시계와 포스트잇을 함께 열었습니다.";
    }
  } catch (_) {
    pairedWindow?.close();
    if (isPairedPage) pairedStatus.textContent = "항상 위에 띄울 수 없어 이 화면에 함께 표시합니다.";
    else window.location.assign(pairedLink.href);
  } finally {
    openingPair = false;
  }
}

if (isPairedPage) {
  document.body.classList.add("paired-window");
  document.title = "시계와 포스트잇";
  document.getElementById("clock-workspace").hidden = true;
  document.getElementById("paired-workspace").hidden = false;
  pairedMount.append(createPairedViews(document));
  pairedButton.hidden = !documentPiP || window.top !== window.self;
  pairedButton.addEventListener("click", openPairedWindow);
} else if (isCompactClock) {
  document.body.classList.add("clock-compact");
} else if (documentPiP && window.top === window.self) {
  pairedLink.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openPairedWindow();
  });
}

const canvas = document.createElement("canvas");
canvas.width = 640; canvas.height = 360;
const ctx = canvas.getContext("2d");
const video = document.createElement("video");
video.muted = true;
function loadClockPreferences() {
  try {
    const savedFormat = localStorage.getItem(`${clockKey}-format`) || localStorage.getItem("my-clock-format");
    const savedFace = localStorage.getItem(`${clockKey}-face`) || localStorage.getItem("my-clock-face");
    format.value = savedFormat === "12" ? "12" : "24";
    face.value = savedFace === "analog" ? "analog" : "digital";
  } catch (_) {}
}
function applyPreferences() {
  document.getElementById("digital-clock").hidden = face.value !== "digital";
  document.getElementById("analog-clock").hidden = face.value !== "analog";
  if (card.classList.contains("moved")) {
    const rect = card.getBoundingClientRect();
    moveTo(rect.left, rect.top);
  }
  updateClock();
}
function saveClockPreferences() {
  try {
    localStorage.setItem(`${clockKey}-format`, format.value);
    localStorage.setItem(`${clockKey}-face`, face.value);
  } catch (_) {}
  applyPreferences();
}
format.addEventListener("change", saveClockPreferences);
face.addEventListener("change", saveClockPreferences);
window.addEventListener("storage", (event) => {
  if (isPairedPage || ![null, `${clockKey}-format`, `${clockKey}-face`].includes(event.key)) return;
  loadClockPreferences();
  applyPreferences();
});
function drawWidget(now, hour, suffix) {
  if (!ctx) return;
  ctx.fillStyle = "#17253b"; ctx.fillRect(0, 0, 640, 360);
  ctx.fillStyle = "#f8f6f1"; ctx.textAlign = "center";
  if (face.value === "analog") {
    ctx.beginPath(); ctx.arc(320, 170, 130, 0, Math.PI * 2); ctx.fillStyle = "#f9fafb"; ctx.fill();
    ctx.fillStyle = "#293747"; ctx.font = "bold 24px sans-serif";
    [["12",320,65],["3",427,178],["6",320,290],["9",213,178]].forEach(([n,x,y]) => ctx.fillText(n,x,y));
    const hand = (angle, length, width, color) => { ctx.save(); ctx.translate(320,170); ctx.rotate(angle); ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(0,-length); ctx.lineWidth=width; ctx.lineCap="round"; ctx.strokeStyle=color; ctx.stroke(); ctx.restore(); };
    hand((now.getHours()%12 + now.getMinutes()/60)*Math.PI/6, 65, 7, "#293747");
    hand((now.getMinutes()+now.getSeconds()/60)*Math.PI/30, 92, 5, "#293747");
    hand(now.getSeconds()*Math.PI/30, 103, 2, "#d58968");
    ctx.beginPath(); ctx.arc(320,170,6,0,Math.PI*2); ctx.fillStyle="#d58968"; ctx.fill();
    if (suffix) { ctx.fillStyle="#f8f6f1"; ctx.font="20px sans-serif"; ctx.fillText(suffix,320,340); }
  } else {
    ctx.font = "bold 90px sans-serif";
    ctx.fillText([hour, now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2,"0")).join(":"), 320, 190);
    if (suffix) { ctx.font = "24px sans-serif"; ctx.fillText(suffix, 320, 235); }
  }
}
widgetButton.addEventListener("click", async () => {
  try {
    if (document.pictureInPictureElement === video) { await document.exitPictureInPicture(); return; }
    if (!document.pictureInPictureEnabled || !canvas.captureStream || !video.requestPictureInPicture) throw new Error("unsupported");
    video.srcObject = canvas.captureStream(5);
    await video.play();
    await video.requestPictureInPicture();
    widgetStatus.textContent = "시계 위젯이 열렸습니다.";
  } catch (_) { widgetStatus.textContent = "이 브라우저에서는 위젯을 열 수 없습니다. 데스크톱 Chrome 또는 Edge에서 다시 시도해 주세요."; }
});
video.addEventListener("leavepictureinpicture", () => { widgetStatus.textContent = "시계 위젯이 닫혔습니다."; if (video.srcObject) video.srcObject.getTracks().forEach(track => track.stop()); video.srcObject = null; });
function updateClock() {
  const now = new Date();
  const hour = format.value === "12" ? (now.getHours() % 12 || 12) : now.getHours();
  const suffix = format.value === "12" ? (now.getHours() < 12 ? "오전" : "오후") : "";
  period.textContent = suffix;
  document.getElementById("hour-hand").style.transform = `rotate(${(now.getHours() % 12 + now.getMinutes() / 60 + now.getSeconds() / 3600) * 30}deg)`;
  document.getElementById("minute-hand").style.transform = `rotate(${(now.getMinutes() + now.getSeconds() / 60) * 6}deg)`;
  document.getElementById("second-hand").style.transform = `rotate(${now.getSeconds() * 6}deg)`;
  [hour, now.getMinutes(), now.getSeconds()].forEach((value, i) => {
    const text = String(value).padStart(2, "0");
    const tile = tiles[i];
    if (tile.firstElementChild.textContent !== text) {
      tile.classList.remove("flip");
      void tile.offsetWidth;
      tile.firstElementChild.textContent = text;
      tile.classList.add("flip");
    }
  });
  accessibleTime.textContent = `${suffix} ${hour}시 ${now.getMinutes()}분 ${now.getSeconds()}초`;
  accessibleTime.dateTime = now.toISOString();
  date.textContent = new Intl.DateTimeFormat("ko-KR", {year:"numeric", month:"long", day:"numeric", weekday:"long"}).format(now);
  if (!isCompactClock) drawWidget(now, hour, suffix);
}
if (!isPairedPage) {
  loadClockPreferences();
  applyPreferences();
  setInterval(updateClock, 250);
}
function moveTo(x, y, save = true) {
  x = Math.max(0, Math.min(Math.max(0, window.innerWidth - card.offsetWidth), x));
  y = Math.max(0, Math.min(Math.max(0, window.innerHeight - card.offsetHeight), y));
  card.classList.add("moved");
  card.style.left = `${x}px`;
  card.style.top = `${y}px`;
  if (save) { try { localStorage.setItem(storageKey, JSON.stringify({x, y})); } catch (_) {} }
}
function setSize(value, save = true) {
  const amount = Math.max(70, Math.min(150, Number(value) || 100));
  size.value = amount;
  sizeValue.value = `${amount}%`;
  card.style.setProperty("--size", amount / 100);
  if (card.classList.contains("moved")) {
    const rect = card.getBoundingClientRect();
    moveTo(rect.left, rect.top);
  }
  if (save) { try { localStorage.setItem(sizeKey, amount); } catch (_) {} }
}
if (!isCompactClock && !isPairedPage) {
  try {
    setSize(localStorage.getItem(sizeKey), false);
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) moveTo(saved.x, saved.y);
  } catch (_) {}
}
size.addEventListener("input", () => setSize(size.value));
let drag = null;
handle.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  const rect = card.getBoundingClientRect();
  drag = {id:event.pointerId, dx:event.clientX - rect.left, dy:event.clientY - rect.top};
  handle.setPointerCapture(event.pointerId);
});
handle.addEventListener("pointermove", event => {
  if (drag && drag.id === event.pointerId) moveTo(event.clientX - drag.dx, event.clientY - drag.dy);
});
handle.addEventListener("pointerup", () => { drag = null; });
handle.addEventListener("pointercancel", () => { drag = null; });
handle.addEventListener("keydown", event => {
  const directions = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
  if (!directions[event.key]) return;
  event.preventDefault();
  const rect = card.getBoundingClientRect();
  const step = event.shiftKey ? 25 : 10;
  moveTo(rect.left + directions[event.key][0] * step, rect.top + directions[event.key][1] * step);
});
document.getElementById("reset").addEventListener("click", () => {
  card.classList.remove("moved");
  card.style.left = "";
  card.style.top = "";
  try { localStorage.removeItem(storageKey); } catch (_) {}
});
window.addEventListener("resize", () => {
  if (card.classList.contains("moved")) {
    const rect = card.getBoundingClientRect();
    moveTo(rect.left, rect.top);
  }
});
