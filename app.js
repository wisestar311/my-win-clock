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
function updateClock() {
  const now = new Date();
  [now.getHours(), now.getMinutes(), now.getSeconds()].forEach((value, i) => {
    const text = String(value).padStart(2, "0");
    const tile = tiles[i];
    if (tile.firstElementChild.textContent !== text) {
      tile.classList.remove("flip");
      void tile.offsetWidth;
      tile.firstElementChild.textContent = text;
      tile.classList.add("flip");
    }
  });
  accessibleTime.textContent = `${now.getHours()}시 ${now.getMinutes()}분 ${now.getSeconds()}초`;
  accessibleTime.dateTime = now.toISOString();
  date.textContent = new Intl.DateTimeFormat("ko-KR", {year:"numeric", month:"long", day:"numeric", weekday:"long"}).format(now);
}
updateClock();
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
