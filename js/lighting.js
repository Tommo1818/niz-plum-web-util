// Lighting tab: per-key backlight colours (68 keys x RGB).
// UNTESTED: the read was verified on an unlit Plum 68 Pro S (it still stores a colour table);
// the write sequence comes from NiZ's software and has not been tried on a backlit board.

import { $, el, renderBoard, confirmDialog, download } from "./ui.js";
import { KEYS } from "./layout.js";
import { LIGHT_BYTES } from "./niz.js";

const PALETTE = [
  ["Off", "#000000"], ["Red", "#ff0000"], ["Green", "#00ff00"], ["Yellow", "#ffff00"],
  ["Blue", "#0000ff"], ["Cyan", "#00ffff"], ["Magenta", "#ff00ff"], ["White", "#ffffff"],
];

// Colour table read from a factory Plum 68 Pro S: number row yellow, letters magenta,
// modifiers green, arrows blue, right-hand column cyan.
function factoryTable() {
  const Y = [255, 255, 0], M = [255, 0, 255], G = [0, 255, 0], B = [0, 0, 255], C = [0, 255, 255];
  const map = {};
  for (let n = 1; n <= 14; n++) map[n] = Y;
  for (const n of [15, 30, 44, 58]) map[n] = C;
  for (const n of [16, 31, 43, 45, 56, 59, 60, 61, 63, 64, 65]) map[n] = G;
  for (const n of [57, 66, 67, 68]) map[n] = B;
  const out = new Uint8Array(LIGHT_BYTES);
  for (let n = 1; n <= 68; n++) out.set(map[n] || M, (n - 1) * 3);
  return out;
}

const st = {
  original: null,   // as read from the keyboard
  table: factoryTable(),
  colour: "#74d6c4",
  getKb: () => null,
  painting: false,
};

const hex = (r, g, b) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const keyHex = (n) => hex(...st.table.subarray((n - 1) * 3, n * 3));
const dirty = () => st.original && st.table.some((v, i) => v !== st.original[i]);

export function initLighting({ getKb }) {
  st.getKb = getKb;
  $("#light-read").addEventListener("click", readFromKeyboard);
  $("#light-write").addEventListener("click", writeToKeyboard);
  $("#light-fill").addEventListener("click", () => { for (let n = 1; n <= 68; n++) paint(n, false); render(); });
  $("#light-factory").addEventListener("click", () => { st.table = factoryTable(); render(); });
  $("#light-rainbow").addEventListener("click", () => {
    for (const k of KEYS) {
      const h = (k.x / 16) * 300;
      st.table.set(hsvToRgb(h, 1, 1), (k.n - 1) * 3);
    }
    render();
  });
  $("#light-custom").addEventListener("input", (e) => { st.colour = e.target.value; renderPalette(); });
  window.addEventListener("pointerup", () => { st.painting = false; });
}

export async function onLightingKeyboardChanged() {
  st.original = null;
  if (st.getKb()) await readFromKeyboard().catch(() => {});
  else { st.table = factoryTable(); render(); }
}

export function renderLighting() {
  render();
}

function paint(n, rerender = true) {
  st.table.set(rgb(st.colour), (n - 1) * 3);
  if (rerender) {
    const btn = $(`#kb-light .key[data-n="${n}"]`);
    btn?.style.setProperty("--led", st.colour);
    updateButtons();
  }
}

function render() {
  renderPalette();
  renderBoard($("#kb-light"), {
    label: (n) => KEYS[n - 1].legend,
    title: (k) => `${k.legend}: ${keyHex(k.n)}`,
    onPointer: (n, e) => { e.preventDefault(); st.painting = true; paint(n); },
    extra: () => el("span", { class: "swatch" }),
  });
  for (const btn of $("#kb-light").querySelectorAll(".key")) {
    const c = keyHex(Number(btn.dataset.n));
    btn.style.setProperty("--led", c === "#000000" ? "transparent" : c);
  }
  updateButtons();
}

function renderPalette() {
  $("#light-swatches").replaceChildren(...PALETTE.map(([name, c]) => el("button", {
    class: "swatch-btn", type: "button", title: name, "aria-label": name,
    style: `--c:${c}`, "aria-pressed": String(st.colour === c),
    onclick: () => { st.colour = c; $("#light-custom").value = c; renderPalette(); },
  })));
}

function updateButtons() {
  const kb = st.getKb();
  $("#light-read").disabled = !kb;
  $("#light-write").disabled = !kb || !st.original || !dirty();
  $("#light-state").textContent = !kb ? "Demo · factory colour table"
    : !st.original ? "Not read yet"
    : dirty() ? "Unsaved colour changes" : "Matches the keyboard";
}

async function readFromKeyboard() {
  const kb = st.getKb();
  if (!kb) return;
  try {
    const t = await kb.readLighting();
    st.original = t.slice();
    st.table = t.slice();
    render();
  } catch (e) {
    $("#light-state").textContent = `Couldn't read lighting: ${e.message}`;
  }
}

async function writeToKeyboard() {
  const kb = st.getKb();
  if (!kb || !st.original) return;
  const ok = await confirmDialog("Write backlight colours? (untested)", [
    el("p", {}, "This lighting write has not been tested on a backlit keyboard. It copies exactly what NiZ's own software sends, but there's no guarantee."),
    el("p", {}, "A backup of the current colour table downloads first. Only the per-key colours are changed; your keymap is not touched."),
  ], "Back up & write");
  if (!ok) return;
  try {
    download(`plum68-lighting-${Date.now()}.json`, JSON.stringify({
      format: "niz-web-lighting", formatVersion: 1, savedAt: new Date().toISOString(),
      bytes: Array.from(st.original, (b) => b.toString(16).padStart(2, "0")).join(""),
    }));
    await kb.writeLighting(st.table);
    await new Promise((r) => setTimeout(r, 300));
    const back = await kb.readLighting();
    const same = back.every((v, i) => v === st.table[i]);
    st.original = back.slice();
    st.table = back.slice();
    render();
    $("#light-state").textContent = same ? "Written and verified ✓" : "Written, but the keyboard reads back different colours";
  } catch (e) {
    $("#light-state").textContent = `Write failed: ${e.message}`;
  }
}

function hsvToRgb(h, sat, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * sat * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}
