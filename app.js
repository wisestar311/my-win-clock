"use strict";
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
const canvas = document.createElement("canvas");
canvas.width = 640; canvas.height = 360;
const ctx = canvas.getContext("2d");
const video = document.createElement("video");
video.muted = true;
try { format.value = localStorage.getItem("my-clock-format") === "12" ? "12" : "24"; face.value = localStorage.getItem("my-clock-face") === "analog" ? "analog" : "digital"; } catch (_) {}
function applyPreferences() {
  document.getElementById("digital-clock").hidden = face.value !== "digital";
  document.getElementById("analog-clock").hidden = face.value !== "analog";
  if (card.classList.contains("moved")) {
    const rect = card.getBoundingClientRect();
    moveTo(rect.left, rect.top);
  }
  try { localStorage.setItem("my-clock-format", format.value); localStorage.setItem("my-clock-face", face.value); } catch (_) {}
  updateClock();
}
format.addEventListener("change", applyPreferences);
face.addEventListener("change", applyPreferences);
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
    ctx.fillText([hour, now.getMinutes(), now.getSeconds()].map((n, i) => i === 0 && suffix ? String(n) : String(n).padStart(2,"0")).join(":"), 320, 190);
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
    // 12시간제의 시는 앞자리 0 없이(예: 9) 표시해 24시간제(09)와 구분한다.
    const text = i === 0 && suffix ? String(value) : String(value).padStart(2, "0");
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
  // 위젯 그리기에 실패해도 화면 시계 갱신에는 영향이 없도록 분리한다.
  try { drawWidget(now, hour, suffix); } catch (_) {}
}
applyPreferences();
setInterval(updateClock, 250);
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
try {
  setSize(localStorage.getItem(sizeKey), false);
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) moveTo(saved.x, saved.y);
} catch (_) {}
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
