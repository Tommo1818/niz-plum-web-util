import { keyInfo } from "./keycodes.js";
import { KEYS, GRID_ROWS } from "./layout.js";

export const $ = (sel, root = document) => root.querySelector(sel);

export function el(tag, attrs = {}, ...children) {
  const node = document.createElementNS(
    tag === "svg" || attrs.svg ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1999/xhtml", tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null || k === "svg") continue;
    if (k === "class") node.setAttribute("class", v);
    else if (k === "style") node.style.cssText = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}

/** SVG element helper. */
export const s = (tag, attrs = {}, ...children) => el(tag, { ...attrs, svg: true }, ...children);

/**
 * Draw the 68-key board into `container`.
 * @param {HTMLElement} container
 * @param {{codeFor?: (n:number)=>number, onClick?: (n:number, e:Event)=>void, classFor?: (n:number)=>string,
 *          extra?: (n:number)=>Node, title?: (k:any, info:any)=>string, label?: (n:number)=>string,
 *          onPointer?: (n:number, e:PointerEvent)=>void}} opts
 */
export function renderBoard(container, { codeFor, onClick, classFor, extra, title, label, onPointer } = {}) {
  container.replaceChildren();
  const inner = el("div", { class: "kb-inner", style: `height: calc(100cqw / 16 * ${GRID_ROWS})` });
  const gap = 0.06;
  for (const k of KEYS) {
    const code = codeFor ? codeFor(k.n) : null;
    const info = code != null ? keyInfo(code) : null;
    const text = label ? label(k.n) : info ? info.label : k.legend;
    const showLegend = info && info.label.toLowerCase() !== k.legend.toLowerCase();
    const btn = el("button", {
      class: ["key", code === 0 && "empty", info?.unknown && "unknown", classFor?.(k.n)].filter(Boolean).join(" "),
      type: "button",
      style: `left: calc(var(--u) * ${k.x + gap / 2}); top: calc(var(--u) * ${k.y + gap / 2});` +
        `width: calc(var(--u) * ${k.w - gap}); height: calc(var(--u) * ${1 - gap});`,
      dataset: { n: k.n, cap: k.cap, ...(info && code !== 0 && !info.unknown ? { cat: info.cat } : {}) },
      title: title ? title(k, info) : info ? `${k.legend}: ${info.name}` : k.legend,
      tabindex: onClick || onPointer ? 0 : -1,
      onclick: onClick ? (e) => onClick(k.n, e) : null,
      onpointerdown: onPointer ? (e) => onPointer(k.n, e) : null,
      onpointerenter: onPointer ? (e) => e.buttons === 1 && onPointer(k.n, e) : null,
    },
    showLegend ? el("span", { class: "legend" }, k.legend) : null,
    el("span", { class: "main" }, code === 0 ? "·" : text),
    extra ? extra(k.n) : null);
    inner.append(btn);
  }
  container.append(inner);
  return inner;
}

export function confirmDialog(title, body, okLabel = "OK") {
  const dlg = $("#confirm");
  $("#confirm-title").textContent = title;
  $("#confirm-body").replaceChildren(...body);
  $("#confirm-ok").textContent = okLabel;
  dlg.returnValue = "cancel";
  dlg.showModal();
  return new Promise((resolve) => dlg.addEventListener("close", () => resolve(dlg.returnValue === "ok"), { once: true }));
}

export function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function store(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem(`plum68.${key}`) ?? "null");
    localStorage.setItem(`plum68.${key}`, JSON.stringify(value));
  } catch { return null; }
  return value;
}
