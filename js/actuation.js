// Actuation tab: live key travel from the keyboard (opcode 0xCF) and the dynamic rapid
// trigger table (0xD3 read / 0xD2 write), per key: upper limit, lower limit, threshold.
//
// The trace is real data: depth comes from the keyboard, and the "registered" / "released"
// markers are the browser's own keydown/keyup events placed at the depth the key was at.
// So the markers show what the firmware actually did, whatever the settings are thought to mean.

import { $, el, s, renderBoard, confirmDialog, download } from "./ui.js";
import { KEYS, KEY_BY_CODE } from "./layout.js";
import { TRIGGER_BYTES, TRIGGER_LIMITS, thresholdMm } from "./niz.js";

const FACTORY = [10, 25, 0];
const PRESETS = { factory: [10, 25, 0], fast: [8, 30, 0], calm: [28, 30, 4] };
const TRACE_MS = 3000;
const MAX_DEPTH = 40;              // 4.0 mm, in the keyboard's 0.1 mm units
const POLL_ACTIVE_MS = 25;         // ~40 Hz while typing/moving (keeps MCU responsive)
const POLL_IDLE_MS = 100;          // ~10 Hz when the traced key is at rest
const POLL_MIN_GAP_MS = 10;        // always leave breathing room between HID requests
const ACTIVE_HOLD_MS = 1500;       // stay at active rate briefly after the last key event
const PASSIVE_TAGS = ["INPUT", "SELECT", "TEXTAREA"];
const BLOCK_DEFAULT = new Set(["Space", "Quote", "Slash", "Backspace", "ArrowUp", "ArrowDown",
  "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Enter"]);

const mm = (units) => `${(units / 10).toFixed(1)} mm`;

const st = {
  getKb: () => null,
  active: false,
  polling: false,
  userPaused: false,
  calibrating: false,
  windowFocused: true,
  focus: 32,           // physical key whose travel is traced (A)
  locked: false,       // user clicked a key on the live map
  depth: new Array(69).fill(0),
  trace: [],           // {t, d} for the focus key
  events: [],          // {t, d, kind: "act"|"rel"} for the focus key
  maxDepth: 0,
  lastAct: null, lastRel: null,
  lastActivity: 0,
  pollCount: 0, pollRate: 0, rateAt: 0,
  errors: 0,
  // trigger table
  original: null,      // Uint8Array(204) as read from the keyboard
  table: Uint8Array.from({ length: TRIGGER_BYTES }, (_, i) => FACTORY[i % 3]),
  selected: new Set(),
  form: [...FACTORY],
};

let svg, g = {}, raf = 0;
let wakeTimer = 0, wakeResolve = null;

function sleepPoll(ms) {
  return new Promise((resolve) => {
    wakeResolve = resolve;
    wakeTimer = setTimeout(() => { wakeTimer = 0; wakeResolve = null; resolve(); }, ms);
  });
}

function wakePoll() {
  if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = 0; }
  if (wakeResolve) { const r = wakeResolve; wakeResolve = null; r(); }
}

const shouldPoll = () => st.active && !st.userPaused && !st.calibrating && st.windowFocused && !!st.getKb();

function syncPolling() {
  if (shouldPoll()) {
    startPolling();
  } else {
    st.polling = false;
    wakePoll();
  }
}

// ---------------------------------------------------------------- public API

export function initActuation({ getKb }) {
  st.getKb = getKb;
  st.windowFocused = !document.hidden && document.hasFocus();
  buildScope();
  buildEditor();
  buildCalibration();
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("focus", () => { st.windowFocused = !document.hidden; syncPolling(); });
  window.addEventListener("blur", () => { st.windowFocused = false; syncPolling(); });
  document.addEventListener("visibilitychange", () => {
    st.windowFocused = !document.hidden && document.hasFocus();
    syncPolling();
  });
  $("#act-toggle").addEventListener("click", () => {
    st.userPaused = !st.userPaused;
    syncPolling();
  });
}

export function setActuationActive(on) {
  st.active = on;
  if (on) {
    st.windowFocused = !document.hidden && document.hasFocus();
    renderAll();
    if (!raf) raf = requestAnimationFrame(frame);
    syncPolling();
  } else {
    cancelAnimationFrame(raf);
    raf = 0;
    st.polling = false;
    wakePoll();
  }
}

export async function onKeyboardChanged() {
  st.original = null;
  st.errors = 0;
  const kb = st.getKb();
  if (kb) {
    try {
      const t = await kb.readTrigger();
      st.original = t.slice();
      st.table = t.slice();
    } catch (e) {
      setState(`Couldn't read trigger settings: ${e.message}`);
    }
  } else {
    st.table = Uint8Array.from({ length: TRIGGER_BYTES }, (_, i) => FACTORY[i % 3]);
  }
  if (st.active) { renderAll(); syncPolling(); }
}

// ---------------------------------------------------------------- live polling

async function startPolling() {
  if (st.polling || !shouldPoll()) return;
  st.polling = true;
  st.pollCount = 0;
  st.rateAt = performance.now();
  while (st.polling && shouldPoll()) {
    const kb = st.getKb();
    if (!kb) break;
    const key = st.focus;
    const t0 = performance.now();
    try {
      const d = await kb.readTravel(key);
      st.errors = 0;
      const t = performance.now();
      if (key === st.focus) {
        st.depth[key] = d;
        st.trace.push({ t, d });
        st.maxDepth = Math.max(st.maxDepth, d);
        st.pollCount++;
        if (d >= 2) st.lastActivity = t;
        // markers recorded before we had a fresh reading for this key take this one
        for (const ev of st.events) {
          if (ev.d != null) continue;
          ev.d = d;
          if (ev.kind === "act") { st.lastAct = d; st.maxDepth = d; } else st.lastRel = d;
        }
      }
      const targetMs = t - st.lastActivity < ACTIVE_HOLD_MS ? POLL_ACTIVE_MS : POLL_IDLE_MS;
      const wait = Math.max(POLL_MIN_GAP_MS, targetMs - (t - t0));
      await sleepPoll(wait);
    } catch (e) {
      if (++st.errors > 20) {
        st.polling = false;
        setCaption(`Live travel stopped: ${e.message}`);
        break;
      }
      await sleepPoll(POLL_IDLE_MS);
    }
  }
  st.polling = false;
}

function setFocus(n, lock = false) {
  if (lock) st.locked = !(st.locked && st.focus === n);
  st.lastActivity = performance.now();
  if (n === st.focus) { wakePoll(); return; }
  st.depth[st.focus] = 0;
  st.focus = n;
  st.trace = [];
  st.events = [];
  st.maxDepth = 0;
  st.lastAct = st.lastRel = null;
  updateForm(n);
  wakePoll();
}

// Browser key events tell us when the OS saw the key register / release.
function onKeyDown(e) {
  if (!st.active || document.querySelector("dialog[open]") || PASSIVE_TAGS.includes(e.target?.tagName)) return;
  if (BLOCK_DEFAULT.has(e.code) && !e.ctrlKey && !e.metaKey) e.preventDefault();
  if (e.repeat) return;
  const n = KEY_BY_CODE.get(e.code);
  if (!n) return;
  st.lastActivity = performance.now();
  let fresh = true;
  if (!st.locked && n !== st.focus) { setFocus(n); fresh = false; }
  if (n === st.focus) addEvent("act", fresh);
  wakePoll();
}

function onKeyUp(e) {
  if (!st.active) return;
  if (BLOCK_DEFAULT.has(e.code) && !PASSIVE_TAGS.includes(e.target?.tagName)) e.preventDefault();
  const n = KEY_BY_CODE.get(e.code);
  if (n && n === st.focus) {
    st.lastActivity = performance.now();
    addEvent("rel", st.events.every((ev) => ev.d != null));
    wakePoll();
  }
}

/** Mark where the OS saw the key register/release. If we've only just started tracing this key,
 *  its last depth is stale, so the marker waits for the next live reading (~2 ms later). */
function addEvent(kind, fresh) {
  const d = fresh && st.getKb() ? st.depth[st.focus] : null;
  st.events.push({ t: performance.now(), d, kind });
  if (d == null) return;
  if (kind === "act") { st.lastAct = d; st.maxDepth = d; } else st.lastRel = d;
}

// ---------------------------------------------------------------- the trace

const W = 680, H = 300, TOP = 26, TRAVEL = 230, GX = 120, GW = 540, KX = 28, KW = 64;
const yOf = (d) => TOP + (Math.min(d, MAX_DEPTH) / MAX_DEPTH) * TRAVEL;

function buildScope() {
  svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Live key travel" });
  const grid = s("g", {});
  for (let mmv = 0; mmv <= 4; mmv++) {
    const y = yOf(mmv * 10);
    grid.append(s("line", { x1: GX, x2: GX + GW, y1: y, y2: y, class: "sv-grid", opacity: 0.7 }));
    grid.append(s("text", { x: GX - 8, y: y + 3, "text-anchor": "end", class: "sv-tick" }, `${mmv}.0`));
  }
  grid.append(s("text", { x: GX - 8, y: TOP - 12, "text-anchor": "end", class: "sv-tick" }, "MM"));
  svg.append(grid);

  g.zone = s("rect", { x: GX, width: GW, class: "sv-zone" });
  g.upper = s("line", { x1: GX, x2: GX + GW, class: "sv-trigger" });
  g.upperLabel = s("text", { x: GX + GW - 6, "text-anchor": "end", class: "sv-label" });
  g.lower = s("line", { x1: GX, x2: GX + GW, class: "sv-lower" });
  g.lowerLabel = s("text", { x: GX + GW - 6, "text-anchor": "end", class: "sv-label lower" });
  svg.append(g.zone, g.upper, g.upperLabel, g.lower, g.lowerLabel);

  // key cross-section on the left
  svg.append(s("rect", { x: KX + 10, y: TOP + TRAVEL + 14, width: KW - 20, height: 18, rx: 4, class: "sv-housing" }));
  g.stem = s("rect", { x: KX + KW / 2 - 6, width: 12, rx: 3, class: "sv-stem" });
  g.cap = s("rect", { x: KX, width: KW, height: 20, rx: 6, class: "sv-keycap" });
  g.capText = s("text", { x: KX + KW / 2, "text-anchor": "middle", class: "sv-cap" });
  svg.append(g.stem, g.cap, g.capText);

  svg.append(s("rect", { x: GX, y: TOP - 4, width: GW, height: TRAVEL + 8, rx: 6, class: "sv-frame" }));
  g.path = s("path", { class: "sv-trace" });
  g.markers = s("g", {});
  svg.append(g.path, g.markers);
  svg.append(s("text", { x: GX, y: H - 6, class: "sv-tick" }, `−${TRACE_MS / 1000}s`),
    s("text", { x: GX + GW, y: H - 6, "text-anchor": "end", class: "sv-tick" }, "now"));
  $("#act-svg").replaceChildren(svg);
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const live = !!st.getKb();
  $("#act-empty").hidden = live;

  // settings lines for the focus key (pending edits included)
  const [u, l, th] = keyValues(st.focus);
  const yu = yOf(u), yl = yOf(l);
  for (const [a, v] of [["y1", yu], ["y2", yu]]) g.upper.setAttribute(a, v);
  for (const [a, v] of [["y1", yl], ["y2", yl]]) g.lower.setAttribute(a, v);
  g.zone.setAttribute("y", yu);
  g.zone.setAttribute("height", Math.max(0, yl - yu));
  g.upperLabel.setAttribute("y", yu - 5);
  g.upperLabel.textContent = `UPPER ${mm(u)}`;
  g.lowerLabel.setAttribute("y", yl + 12);
  g.lowerLabel.textContent = `LOWER ${mm(l)} · THRESHOLD ${thresholdMm(th).toFixed(1)} mm`;

  // key cross-section
  const d = live ? st.depth[st.focus] : 0;
  const capY = yOf(d) - 10;
  g.cap.setAttribute("y", capY);
  g.capText.setAttribute("y", capY - 6);
  g.capText.textContent = KEYS[st.focus - 1].legend;
  g.stem.setAttribute("y", capY + 20);
  g.stem.setAttribute("height", Math.max(2, TOP + TRAVEL + 14 - (capY + 20)));

  // trace
  while (st.trace.length && now - st.trace[0].t > TRACE_MS) st.trace.shift();
  while (st.events.length && now - st.events[0].t > TRACE_MS) st.events.shift();
  const x = (t) => GX + GW - ((now - t) / TRACE_MS) * GW;
  let path = "";
  const step = Math.max(1, Math.floor(st.trace.length / 600));
  for (let i = 0; i < st.trace.length; i += step) {
    const p = st.trace[i];
    path += `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${yOf(p.d).toFixed(1)}`;
  }
  g.path.setAttribute("d", path);
  g.markers.replaceChildren(...st.events.filter((ev) => ev.d != null).map((ev) => s("circle", {
    cx: x(ev.t).toFixed(1), cy: yOf(ev.d).toFixed(1), r: 4.5, class: ev.kind === "act" ? "sv-act" : "sv-rel",
  })));

  // readouts, ~10 times a second
  if (now - (frame.last || 0) > 100) {
    frame.last = now;
    if (now - st.rateAt > 1000) {
      st.pollRate = Math.round((st.pollCount * 1000) / (now - st.rateAt));
      st.pollCount = 0;
      st.rateAt = now;
    }
    $("#m-depth").textContent = live ? mm(d) : "–";
    $("#m-max").textContent = live && st.maxDepth ? mm(st.maxDepth) : "–";
    $("#m-act").textContent = st.lastAct == null ? "–" : mm(st.lastAct);
    $("#m-rel").textContent = st.lastRel == null ? "–" : mm(st.lastRel);
    $("#act-key").textContent = `${KEYS[st.focus - 1].hint}${st.locked ? " · locked" : ""}`;
    $("#act-mode").textContent = !live ? "offline"
      : st.userPaused ? "paused"
      : !st.windowFocused ? "paused · unfocused"
      : st.polling ? `${st.pollRate} samples/s` : "paused";
    const toggle = $("#act-toggle");
    toggle.hidden = !live;
    toggle.textContent = st.userPaused ? "Resume" : "Pause";
    $("#act-live-dot").classList.toggle("live", live && st.polling && d >= 3);
    for (const btn of $("#act-board").querySelectorAll(".key")) {
      const n = Number(btn.dataset.n);
      btn.style.setProperty("--d", (Math.min(st.depth[n], MAX_DEPTH) / MAX_DEPTH).toFixed(2));
      btn.classList.toggle("selected", n === st.focus);
    }
  }
}

function setCaption(text) { $("#act-caption").textContent = text; }

// ---------------------------------------------------------------- settings editor

function keyValues(n) {
  return Array.from(st.table.subarray((n - 1) * 3, n * 3));
}
const dirty = () => st.original && st.table.some((v, i) => v !== st.original[i]);
const keyDirty = (n) => st.original && [0, 1, 2].some((i) => st.table[(n - 1) * 3 + i] !== st.original[(n - 1) * 3 + i]);

function buildEditor() {
  const sliders = [["#trig-upper", 0], ["#trig-lower", 1], ["#trig-thresh", 2]];
  for (const [sel, i] of sliders) {
    $(sel).addEventListener("input", (e) => {
      st.form[i] = Number(e.target.value);
      // keep upper above lower
      if (i === 0 && st.form[0] >= st.form[1]) st.form[1] = Math.min(TRIGGER_LIMITS.lower.max, st.form[0] + 1);
      if (i === 1 && st.form[1] <= st.form[0]) st.form[0] = Math.max(TRIGGER_LIMITS.upper.min, st.form[1] - 1);
      renderForm();
    });
  }
  $("#trig-presets").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-preset]");
    if (!b) return;
    st.form = [...PRESETS[b.dataset.preset]];
    renderForm();
  });
  $("#trig-apply").addEventListener("click", () => {
    for (const n of st.selected) st.table.set(st.form, (n - 1) * 3);
    renderAll();
  });
  $("#trig-all").addEventListener("click", () => { KEYS.forEach((k) => st.selected.add(k.n)); renderAll(); });
  $("#trig-clear").addEventListener("click", () => { st.selected.clear(); renderAll(); });
  $("#trig-discard").addEventListener("click", () => { if (st.original) st.table = st.original.slice(); renderAll(); });
  $("#trig-factory-all").addEventListener("click", () => {
    for (let n = 1; n <= 68; n++) st.table.set(FACTORY, (n - 1) * 3);
    renderAll();
  });
  $("#trig-write").addEventListener("click", writeToKeyboard);
  $("#trig-restore").addEventListener("change", restoreFromFile);
  renderBoard($("#act-board"), {
    label: (n) => KEYS[n - 1].legend,
    onClick: (n) => setFocus(n, true),
    title: (k) => `${k.legend}: click to trace this key`,
  });
}

function updateForm(n) {
  if (st.selected.size) return; // don't clobber what the user is setting up
  st.form = keyValues(n);
  renderForm();
}

function renderForm() {
  const [u, l, t] = st.form;
  $("#trig-upper").value = u;
  $("#trig-lower").value = l;
  $("#trig-thresh").value = t;
  $("#trig-upper-out").textContent = mm(u);
  $("#trig-lower-out").textContent = mm(l);
  $("#trig-thresh-out").textContent = `${thresholdMm(t).toFixed(1)} mm`;
  for (const b of $("#trig-presets").children) {
    b.setAttribute("aria-pressed", String(PRESETS[b.dataset.preset].every((v, i) => v === st.form[i])));
  }
}

function setState(text) { $("#trig-state").textContent = text; }

function renderAll() {
  renderForm();
  const kb = st.getKb();
  const n = st.selected.size;
  $("#trig-sel-count").textContent = n ? `${n} key${n === 1 ? "" : "s"} selected` : "No keys selected";
  $("#trig-apply").disabled = !n;
  $("#trig-write").disabled = !kb || !dirty();
  $("#trig-discard").disabled = !dirty();
  $("#trig-restore").disabled = !kb;
  $("#trig-restore-label").setAttribute("aria-disabled", String(!kb));
  $("#calib-open").disabled = !kb;
  setState(!kb ? "Demo · factory values" : !st.original ? "Not read yet" : dirty() ? "Unsaved changes" : "Matches the keyboard");

  renderBoard($("#trig-board"), {
    label: (n) => (st.table[(n - 1) * 3] / 10).toFixed(1),
    extra: (n) => {
      const [, l, t] = keyValues(n);
      return el("span", { class: "sub" }, `${(l / 10).toFixed(1)} · ${thresholdMm(t).toFixed(1)}`);
    },
    classFor: (n) => [st.selected.has(n) && "picked", keyDirty(n) && "changed"].filter(Boolean).join(" "),
    title: (k) => {
      const [u, l, t] = keyValues(k.n);
      return `${k.legend}: upper ${mm(u)}, lower ${mm(l)}, threshold ${thresholdMm(t).toFixed(1)} mm`;
    },
    onClick: (n) => {
      if (st.selected.has(n)) st.selected.delete(n); else st.selected.add(n);
      if (st.selected.size === 1) st.form = keyValues(n);
      setFocus(n);
      renderAll();
    },
  });
}

async function writeToKeyboard() {
  const kb = st.getKb();
  if (!kb || !dirty()) return;
  const changed = KEYS.filter((k) => keyDirty(k.n)).length;
  const ok = await confirmDialog("Write rapid trigger settings?", [
    el("p", {}, `This sends the trigger settings for all 68 keys (${changed} changed) to the keyboard, exactly the way NiZ's 68 Pro app does.`),
    el("p", {}, "A backup of the current settings downloads first. Your keymap and lighting aren't touched."),
  ], "Back up & write");
  if (!ok) return;
  try {
    download(`plum68-trigger-${Date.now()}.json`, backupJson(st.original));
    setState("Writing…");
    await kb.writeTrigger(st.table);
    await new Promise((r) => setTimeout(r, 300));
    const back = await kb.readTrigger();
    const same = back.every((v, i) => v === st.table[i]);
    st.original = back.slice();
    st.table = back.slice();
    renderAll();
    setState(same ? "Written and verified ✓" : "Written, but the keyboard reads back different values");
  } catch (e) {
    setState(`Write failed: ${e.message}`);
  }
}

function backupJson(bytes) {
  return JSON.stringify({
    format: "niz-web-trigger", formatVersion: 1, savedAt: new Date().toISOString(),
    bytes: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
  });
}

async function restoreFromFile(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== "niz-web-trigger" || !/^[0-9a-f]{408}$/i.test(data.bytes || "")) {
      throw new Error("That isn't a trigger backup from this tool.");
    }
    st.table = Uint8Array.from(data.bytes.match(/../g).map((h) => parseInt(h, 16)));
    renderAll();
    setState("Backup loaded. Press Write to keyboard to apply it.");
  } catch (err) {
    setState(err.message);
  }
}

// ---------------------------------------------------------------- sensor calibration

function buildCalibration() {
  const dlg = $("#calib-dialog");
  const step1 = $("#calib-step-1");
  const busy = $("#calib-step-busy");
  const step2 = $("#calib-step-2");
  const bar = $("#calib-progress");
  const status = $("#calib-status");
  let locked = false;
  let pressCount = 0;

  const showStep = (which) => {
    step1.hidden = which !== 1;
    busy.hidden = which !== "busy";
    step2.hidden = which !== 2;
  };

  const unlockAndClose = async () => {
    const kb = st.getKb();
    if (locked && kb) {
      locked = false;
      try { await kb.keyLock(false); } catch {}
    }
    st.calibrating = false;
    if (dlg.open) dlg.close();
    syncPolling();
  };

  $("#calib-open").addEventListener("click", () => {
    if (!st.getKb()) return;
    st.calibrating = true;
    syncPolling();
    pressCount = 0;
    status.textContent = "";
    showStep(1);
    dlg.showModal();
  });

  $("#calib-cancel-1").addEventListener("click", unlockAndClose);
  $("#calib-finish").addEventListener("click", unlockAndClose);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); unlockAndClose(); });

  $("#calib-start").addEventListener("click", async () => {
    const kb = st.getKb();
    if (!kb) return unlockAndClose();
    showStep("busy");
    bar.value = 0;
    try {
      await kb.keyLock(true);
      locked = true;
      await kb.calibInit();
      const totalMs = 3000;
      const t0 = performance.now();
      while (performance.now() - t0 < totalMs) {
        bar.value = Math.min(1, (performance.now() - t0) / totalMs);
        await new Promise((r) => setTimeout(r, 60));
      }
      bar.value = 1;
      status.textContent = "Initial baseline saved ✓";
      showStep(2);
    } catch (e) {
      status.textContent = `Calibration failed: ${e.message}`;
      showStep(2);
    }
  });

  $("#calib-press").addEventListener("click", async () => {
    const kb = st.getKb();
    if (!kb) return unlockAndClose();
    const btn = $("#calib-press");
    btn.disabled = true;
    status.textContent = "Calibrating held key(s)…";
    try {
      await kb.calibPress();
      pressCount++;
      status.textContent = `Press calibration done (${pressCount}) ✓ — release and repeat, or finish.`;
    } catch (e) {
      status.textContent = `Press calibration failed: ${e.message}`;
    } finally {
      btn.disabled = false;
    }
  });
}
