import { NizKeyboard, KeyRecord, isSupported } from "./niz.js";
import { keyInfo, allKeys, CATEGORIES } from "./keycodes.js";
import { KEYS, KEY_COUNT } from "./layout.js";
import { DEFAULT_LAYERS } from "./defaults.js";
import { $, el, renderBoard, confirmDialog, download } from "./ui.js";
import { initActuation, setActuationActive, onKeyboardChanged as actuationKeyboardChanged } from "./actuation.js";
import { initLighting, renderLighting, onLightingKeyboardChanged } from "./lighting.js";

const TABS = ["keymap", "actuation", "shortcuts", "lighting", "usage", "guide"];

// Each profile has three layers, stored consecutively: base, Fn, Fn2. The factory Fn key sends
// code 156 (NiZ's "RightFN"; nizctl's MO(1)), which selects the 2nd layer of the profile.
// Code 166 ("LeftFN", MO(2)) selects the 3rd. The factory layout has no key with code 166.
const LAYER_OFFSET = { base: 0, fn: 1, fn2: 2 };
const LAYER_HINT = {
  base: "What each key does normally.",
  fn: "What each key does while you hold Fn. The Fn key is next to Right Alt.",
  fn2: "A spare layer, used only by a key set to “Fn2”. The factory layout doesn't have one.",
};

const state = {
  /** @type {NizKeyboard|null} */ kb: null,
  firmware: "",
  /** @type {Map<string, KeyRecord>} "layer:key" -> record as read from the keyboard */
  records: new Map(),
  /** @type {KeyRecord[]} order the keyboard sent them in */
  order: [],
  hasMacros: false,
  /** @type {Map<string, number>} pending edits, "layer:key" -> code */
  edits: new Map(),
  profiles: 1,
  profile: 0,
  layer: "base",
  selected: null,
  pickerCat: null,
  pickerQuery: "",
  counters: null,
  tab: "keymap",
};

const recKey = (layer, key) => `${layer}:${key}`;
const layerNumber = (profile, layer) => profile * 3 + LAYER_OFFSET[layer] + 1;

function originalCode(layerNum, key) {
  const r = state.records.get(recKey(layerNum, key));
  if (r) return r.code;
  if (state.kb) return 0;
  // Demo mode: factory layout.
  const offset = (layerNum - 1) % 3;
  return offset === 0 ? DEFAULT_LAYERS.base[key - 1] : DEFAULT_LAYERS.fn[key - 1];
}
function currentCode(layerNum, key) {
  const k = recKey(layerNum, key);
  return state.edits.has(k) ? state.edits.get(k) : originalCode(layerNum, key);
}

// ---------------------------------------------------------------- keymap tab

function renderKeymap() {
  const layerNum = layerNumber(state.profile, state.layer);
  renderBoard($("#kb-keymap"), {
    codeFor: (n) => currentCode(layerNum, n),
    onClick: (n) => { state.selected = n; state.pickerQuery = ""; renderKeymap(); },
    classFor: (n) => [
      state.selected === n && "selected",
      state.edits.has(recKey(layerNum, n)) && "changed",
    ].filter(Boolean).join(" "),
  });
  $("#layer-hint").textContent = LAYER_HINT[state.layer];

  // profile selector
  const seg = $("#profile-seg");
  seg.replaceChildren(...Array.from({ length: Math.max(state.profiles, 1) }, (_, p) =>
    el("button", {
      "aria-pressed": String(p === state.profile),
      onclick: () => { state.profile = p; renderKeymap(); },
    }, `Program ${p + 1}`)));
  seg.hidden = state.profiles < 2;
  for (const b of $("#layer-seg").children) b.setAttribute("aria-pressed", String(b.dataset.layer === state.layer));

  renderDetail();
  renderSavebar();
}

function comboText(layer, key) {
  const k = KEYS[key - 1];
  if (layer === "base") return [el("kbd", {}, k.hint)];
  if (layer === "fn") return [el("kbd", {}, "Fn"), " + ", el("kbd", {}, k.hint)];
  return [el("kbd", {}, "Fn2"), " + ", el("kbd", {}, k.hint)];
}

function renderDetail() {
  const box = $("#detail");
  if (!state.selected) {
    box.replaceChildren(el("p", { class: "muted" }, "Click a key to see what it does",
      state.kb ? " and change it." : ". Connect your keyboard to change it."));
    return;
  }
  const n = state.selected;
  const layerNum = layerNumber(state.profile, state.layer);
  const code = currentCode(layerNum, n);
  const orig = originalCode(layerNum, n);
  const info = keyInfo(code);
  const changed = state.edits.has(recKey(layerNum, n));
  const factory = state.layer === "base" ? DEFAULT_LAYERS.base[n - 1] : DEFAULT_LAYERS.fn[n - 1];

  const head = el("div", { class: "detail-head" },
    el("div", { class: "what" },
      el("span", { class: "card-kicker" }, `Key ${n} · ${KEYS[n - 1].hint} · ${state.layer === "base" ? "Base" : state.layer === "fn" ? "Fn" : "Fn2"} layer`),
      el("h3", {}, code === 0 ? "Nothing assigned" : info.name),
      el("p", { class: "how" }, "Press ", ...comboText(state.layer, n),
        changed ? el("span", { class: "muted" }, `  (was: ${keyInfo(orig).name})`) : null),
      info.desc && code !== 0 ? el("p", { class: "desc" }, info.desc) : null),
    el("div", { class: "actions" },
      changed ? el("button", { class: "btn", onclick: () => setCode(n, orig) }, "Undo") : null,
      state.kb && code !== factory
        ? el("button", { class: "btn", onclick: () => setCode(n, factory), title: `Factory: ${keyInfo(factory).name}` }, "Factory default")
        : null,
      state.kb && code !== 0 ? el("button", { class: "btn", onclick: () => setCode(n, 0) }, "Clear") : null));

  box.replaceChildren(head);
  if (!state.kb) return;
  if (state.hasMacros) {
    box.append(el("p", { class: "banner warn" },
      "This keyboard has macros programmed. Editing is turned off so they don't get damaged; macro support is coming."));
    return;
  }
  box.append(renderPicker(code));
}

function renderPicker(current) {
  const wrap = el("div", { class: "picker" });
  const search = el("input", {
    type: "search", placeholder: "Search keys and functions…", value: state.pickerQuery,
    "aria-label": "Search keys",
    oninput: (e) => { state.pickerQuery = e.target.value; fillGrid(); },
  });
  const cats = Object.values(CATEGORIES).filter((c) => c !== CATEGORIES.none);
  const chips = el("div", { class: "cat-chips" },
    el("button", { "aria-pressed": String(!state.pickerCat), onclick: () => { state.pickerCat = null; renderDetail(); } }, "All"),
    cats.map((c) => el("button", {
      "aria-pressed": String(state.pickerCat === c),
      onclick: () => { state.pickerCat = c; renderDetail(); },
    }, c)));
  const grid = el("div", { class: "pick-grid", role: "listbox", "aria-label": "Choose a function" });
  const all = allKeys();
  function fillGrid() {
    const q = state.pickerQuery.trim().toLowerCase();
    const list = all.filter((k) =>
      (!state.pickerCat || k.cat === state.pickerCat) &&
      (!q || k.name.toLowerCase().includes(q) || k.label.toLowerCase() === q || (k.desc || "").toLowerCase().includes(q)));
    grid.replaceChildren(...list.map((k) => el("button", {
      class: "pick", type: "button", "aria-current": String(k.code === current),
      title: k.desc || k.name,
      onclick: () => setCode(state.selected, k.code),
    }, k.name, el("small", {}, k.cat))));
    if (!list.length) grid.append(el("p", { class: "muted" }, "No matches."));
  }
  fillGrid();
  wrap.append(el("div", { class: "picker-top" }, el("strong", {}, "Change to:"), search), chips, grid);
  return wrap;
}

function setCode(n, code) {
  const layerNum = layerNumber(state.profile, state.layer);
  const k = recKey(layerNum, n);
  if (code === originalCode(layerNum, n)) state.edits.delete(k);
  else state.edits.set(k, code);
  renderKeymap();
}

function renderSavebar() {
  const n = state.edits.size;
  $("#savebar").hidden = n === 0;
  $("#savebar-text").textContent = `${n} unsaved change${n === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------- shortcuts tab

function renderShortcuts() {
  const profile = state.kb ? state.profile : 0;
  const fnLayer = layerNumber(profile, "fn");
  const entries = [];
  for (const k of KEYS) {
    const code = currentCode(fnLayer, k.n);
    if (!code) continue;
    const base = currentCode(layerNumber(profile, "base"), k.n);
    if (code === base) continue; // same as without Fn; not a shortcut
    entries.push({ k, code, info: keyInfo(code) });
  }
  $("#shortcuts-source").textContent = state.kb
    ? `Read from your keyboard (Program ${profile + 1}, firmware ${state.firmware}).`
    : "Showing the factory layout. Connect your keyboard to see your own.";

  renderBoard($("#kb-shortcuts"), {
    codeFor: (n) => {
      const c = currentCode(fnLayer, n);
      return c === currentCode(layerNumber(profile, "base"), n) ? 0 : c;
    },
    title: (k, info) => info && info.label ? `Fn + ${k.hint}: ${info.name}` : k.legend,
  });

  const groupOrder = [CATEGORIES.kb, CATEGORIES.conn, CATEGORIES.mouse, CATEGORIES.light, CATEGORIES.media,
    CATEGORIES.fkey, CATEGORIES.nav, CATEGORIES.number, CATEGORIES.layer, CATEGORIES.none];
  const groups = new Map();
  for (const e of entries) {
    const g = e.info.unknown ? "Unidentified" : e.info.cat;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(e);
  }
  const titles = {
    [CATEGORIES.kb]: "Keyboard settings",
    [CATEGORIES.conn]: "Connection & battery",
    [CATEGORIES.mouse]: "Mouse keys",
    [CATEGORIES.fkey]: "F-keys",
    [CATEGORIES.nav]: "Extra navigation",
    Unidentified: "Not yet identified",
  };
  const colours = {
    [CATEGORIES.kb]: "var(--accent)", [CATEGORIES.conn]: "var(--sky)", [CATEGORIES.mouse]: "var(--green)",
    [CATEGORIES.light]: "var(--amber)", [CATEGORIES.media]: "var(--red)", Unidentified: "var(--dg-line-strong)",
  };
  const sorted = [...groups.keys()].sort((a, b) =>
    (groupOrder.indexOf(a) + 1 || 99) - (groupOrder.indexOf(b) + 1 || 99));

  const list = $("#shortcut-list");
  list.replaceChildren(...sorted.map((g) => {
    const items = groups.get(g);
    // F-keys: collapse into one line rather than twelve.
    if (g === CATEGORIES.fkey && items.length > 3) {
      return el("div", { class: "card" }, el("h3", {}, "F-keys"),
        el("p", { class: "muted", style: "margin:0" }, "Hold ", el("kbd", {}, "Fn"),
          " and use the number row: ", el("kbd", {}, "1"), " = F1 … ", el("kbd", {}, "="), " = F12. ",
          el("kbd", {}, "Fn"), " + ", el("kbd", {}, "Esc"), " types ` (backtick)."));
    }
    return el("div", { class: "card" },
      el("h3", {}, colours[g] ? el("span", { class: "dot", style: `background:${colours[g]}` }) : null, titles[g] || g),
      el("dl", { class: "combos" }, items.flatMap(({ k, info }) => [
        el("dt", {}, el("kbd", {}, "Fn"), " + ", el("kbd", {}, k.hint), "  ", info.name),
        info.desc ? el("dd", {}, info.desc) : null,
      ])));
  }));
}

// ---------------------------------------------------------------- usage tab

function renderUsage() {
  const has = Array.isArray(state.counters) && state.counters.length >= KEY_COUNT;
  $("#usage-empty").hidden = has;
  $("#usage-body").hidden = !has;
  if (!has) return;
  const counts = state.counters.slice(0, KEY_COUNT);
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(...counts, 1);
  const fmt = new Intl.NumberFormat();
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
  const top = counts.map((c, i) => ({ c, k: KEYS[i] })).sort((a, b) => b.c - a.c);

  $("#usage-stats").replaceChildren(
    el("div", { class: "stat" }, el("b", {}, fmt.format(total)), el("span", {}, "total key presses")),
    el("div", { class: "stat" }, el("b", {}, top[0].k.hint), el("span", {}, `most used (${compact.format(top[0].c)})`)),
    el("div", { class: "stat" }, el("b", {}, String(counts.filter((c) => c === 0).length)), el("span", {}, "keys never pressed")));

  renderBoard($("#kb-usage"), {
    extra: (n) => el("span", { class: "count" }, compact.format(counts[n - 1])),
    title: (k) => `${k.legend}: ${fmt.format(counts[k.n - 1])} presses`,
  });
  // Log scale so the heavy hitters don't wash everything else out.
  for (const btn of $("#kb-usage").querySelectorAll(".key")) {
    const c = counts[btn.dataset.n - 1];
    const h = c ? Math.log1p(c) / Math.log1p(max) : 0;
    btn.style.setProperty("--h", h.toFixed(3));
    if (h > 0.62) btn.dataset.hot = "1";
  }
  $("#usage-top").replaceChildren(...top.slice(0, 12).map(({ c, k }) =>
    el("li", {}, k.hint, el("span", { class: "n" }, fmt.format(c)))));
}

// ---------------------------------------------------------------- connection

function setStatus() {
  const chip = $("#conn-status");
  if (state.kb) {
    chip.dataset.state = "on";
    chip.textContent = `Connected · ${state.firmware || state.kb.name}`;
    $("#connect").textContent = "Disconnect";
  } else {
    chip.dataset.state = "demo";
    chip.textContent = "Demo · factory layout";
    $("#connect").textContent = "Connect keyboard";
  }
  const can = !!state.kb;
  $("#backup").disabled = !can;
  $("#restore").disabled = !can;
  $("#restore-label").setAttribute("aria-disabled", String(!can));
}

function showError(err) {
  const box = $("#error");
  if (!err) { box.hidden = true; return; }
  console.error(err);
  box.hidden = false;
  box.textContent = err.message || String(err);
}

async function loadFromKeyboard() {
  const kb = state.kb;
  state.firmware = await kb.version();
  setStatus();
  const { records, hasMacros } = await kb.readKeymap();
  state.order = records;
  state.records = new Map(records.map((r) => [recKey(r.layer, r.key), r]));
  state.hasMacros = hasMacros;
  state.edits.clear();
  const maxLayer = Math.max(...records.map((r) => r.layer), 1);
  state.profiles = Math.ceil(maxLayer / 3);
  if (state.profile >= state.profiles) state.profile = 0;
  try {
    state.counters = await kb.readCounters();
  } catch (e) {
    console.warn("counters unavailable", e);
    state.counters = null;
  }
  renderAll();
}

/** Tell the other tabs the keyboard came or went. */
function keyboardChanged() {
  actuationKeyboardChanged();
  onLightingKeyboardChanged();
}

async function attach(kb) {
  state.kb = kb;
  showError(null);
  try {
    await loadFromKeyboard();
  } catch (e) {
    showError(e);
  }
  keyboardChanged();
}

async function detach() {
  if (state.edits.size && !(await confirmDialog("Disconnect?", [
    el("p", {}, "You have unsaved changes. They'll be lost if you disconnect."),
  ], "Disconnect"))) return;
  try { await state.kb?.close(); } catch {}
  state.kb = null;
  state.records.clear();
  state.order = [];
  state.edits.clear();
  state.counters = null;
  state.profiles = 1;
  state.profile = 0;
  state.firmware = "";
  setStatus();
  renderAll();
  keyboardChanged();
}

async function onConnectClick() {
  if (state.kb) return detach();
  showError(null);
  try {
    const kb = await NizKeyboard.request();
    if (kb) await attach(kb);
  } catch (e) {
    if (e.name !== "NotFoundError") showError(e);
  }
}

// ---------------------------------------------------------------- write / backup / restore

function backupJson() {
  return JSON.stringify({
    format: "niz-web-keymap",
    formatVersion: 1,
    firmware: state.firmware,
    productId: state.kb?.productId,
    savedAt: new Date().toISOString(),
    records: state.order.map((r) => r.toHex()),
  }, null, 1);
}

const backupName = () => `plum68-backup-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.json`;

async function writeRecords(records, title) {
  const dlg = $("#progress");
  $("#progress-title").textContent = title;
  $("#progress-bar").value = 0;
  $("#progress-text").textContent = "Keep the keyboard plugged in.";
  dlg.showModal();
  try {
    await state.kb.writeKeymap(records, (done, total) => {
      $("#progress-bar").value = done / total;
      $("#progress-text").textContent = `Sending key ${done} of ${total}…`;
    });
    $("#progress-text").textContent = "Checking…";
    await new Promise((r) => setTimeout(r, 400));
    const expected = new Map(records.map((r) => [recKey(r.layer, r.key), r.code]));
    await loadFromKeyboard();
    const mismatches = [...expected].filter(([k, code]) => (state.records.get(k)?.code ?? 0) !== code);
    if (mismatches.length) {
      throw new Error(`The keyboard accepted the write, but ${mismatches.length} key(s) read back differently. ` +
        "Your backup file can restore the previous layout.");
    }
    return true;
  } finally {
    dlg.close();
  }
}

async function onWrite() {
  if (!state.kb || !state.edits.size) return;
  const n = state.edits.size;
  const ok = await confirmDialog("Write to keyboard?", [
    el("p", {}, `This saves ${n} change${n === 1 ? "" : "s"} to the keyboard. It rewrites the whole keymap (all profiles and layers), keeping everything you didn't change.`),
    el("p", {}, "A backup of the current keymap downloads first, so you can always go back."),
  ], "Back up & write");
  if (!ok) return;
  showError(null);
  try {
    download(backupName(), backupJson());
    const records = state.order.map((r) => {
      const k = recKey(r.layer, r.key);
      return state.edits.has(k) ? r.withCode(state.edits.get(k)) : r;
    });
    await writeRecords(records, "Writing keymap…");
  } catch (e) {
    showError(e);
  }
}

async function onRestoreFile(e) {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file || !state.kb) return;
  showError(null);
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== "niz-web-keymap" || !Array.isArray(data.records)) throw new Error("That isn't a backup file from this tool.");
    const records = data.records.map((h) => {
      if (typeof h !== "string" || !/^[0-9a-f]{128}$/i.test(h)) throw new Error("The backup file is damaged.");
      return KeyRecord.fromHex(h);
    });
    if (records.length !== state.order.length) {
      throw new Error(`The backup has ${records.length} keys but this keyboard has ${state.order.length}. Was it made on a different model?`);
    }
    const ok = await confirmDialog("Restore this backup?", [
      el("p", {}, `Saved ${data.savedAt ? new Date(data.savedAt).toLocaleString() : "at an unknown time"}` +
        (data.firmware ? ` from firmware ${data.firmware}.` : ".")),
      el("p", {}, "This replaces the keyboard's whole keymap. A backup of the current one downloads first."),
    ], "Back up & restore");
    if (!ok) return;
    download(backupName(), backupJson());
    await writeRecords(records, "Restoring backup…");
  } catch (err) {
    showError(err);
  }
}

// ---------------------------------------------------------------- tabs & boot

function selectTab(tab) {
  state.tab = tab;
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  for (const p of document.querySelectorAll(".tab-panel")) p.hidden = p.id !== `tab-${tab}`;
  try { localStorage.setItem("plum68.tab", tab); } catch {}
  setActuationActive(tab === "actuation");
  renderAll();
}

function renderAll() {
  if (state.tab === "keymap") renderKeymap();
  if (state.tab === "shortcuts") renderShortcuts();
  if (state.tab === "usage") renderUsage();
  if (state.tab === "lighting") renderLighting();
  renderSavebar();
}

/** Light/dark toggle, same behaviour and storage key ("theme") as tommo1818.github.io. */
function initThemeToggle() {
  const root = document.documentElement;
  const toggle = $("#theme-toggle");
  const sync = () => {
    const dark = root.classList.contains("dark");
    const label = dark ? "Switch to light mode" : "Switch to dark mode";
    toggle.setAttribute("aria-pressed", String(dark));
    toggle.setAttribute("aria-label", label);
    toggle.setAttribute("title", label);
  };
  sync();
  toggle.addEventListener("click", () => {
    const dark = root.classList.toggle("dark");
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
    sync();
  });
}

function boot() {
  const supported = isSupported();
  $("#unsupported").hidden = supported;
  $("#connect").disabled = !supported;

  $("#connect").addEventListener("click", onConnectClick);
  for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => selectTab(b.dataset.tab));
  for (const b of $("#layer-seg").children) b.addEventListener("click", () => { state.layer = b.dataset.layer; renderKeymap(); });
  $("#discard").addEventListener("click", () => { state.edits.clear(); renderAll(); });
  $("#write").addEventListener("click", onWrite);
  $("#backup").addEventListener("click", () => download(backupName(), backupJson()));
  $("#restore").addEventListener("change", onRestoreFile);
  $("#usage-refresh").addEventListener("click", async () => {
    try { state.counters = await state.kb.readCounters(); renderUsage(); } catch (e) { showError(e); }
  });
  window.addEventListener("beforeunload", (e) => { if (state.edits.size) e.preventDefault(); });

  if (supported) {
    navigator.hid.addEventListener("disconnect", (e) => {
      if (state.kb && e.device === state.kb.device) {
        state.kb = null;
        state.edits.clear();
        state.records.clear();
        state.order = [];
        state.counters = null;
        state.profiles = 1;
        setStatus();
        renderAll();
        keyboardChanged();
        showError(new Error("Keyboard disconnected."));
      }
    });
    NizKeyboard.reconnect().then((kb) => kb && attach(kb)).catch(() => {});
  }

  const getKb = () => state.kb;
  initActuation({ getKb, getFirmware: () => state.firmware });
  initLighting({ getKb });
  initThemeToggle();

  setStatus();
  let tab = "keymap";
  try { tab = localStorage.getItem("plum68.tab") || tab; } catch {}
  selectTab(TABS.includes(tab) ? tab : "keymap");
  keyboardChanged();
}

boot();
