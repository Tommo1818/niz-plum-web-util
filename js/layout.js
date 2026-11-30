// Physical layout of the Plum 68: key number (1-68, as the firmware numbers them) to
// position on a 16-unit-wide grid. `legend` is the printed keycap, which is what you look
// for on the keyboard, regardless of what the key is currently mapped to. `code` is the
// browser KeyboardEvent.code the factory layout sends (Fn sends nothing the browser can see).

const ROWS = [
  [["Esc", 1, "Escape"], ["1", 1, "Digit1"], ["2", 1, "Digit2"], ["3", 1, "Digit3"], ["4", 1, "Digit4"],
    ["5", 1, "Digit5"], ["6", 1, "Digit6"], ["7", 1, "Digit7"], ["8", 1, "Digit8"], ["9", 1, "Digit9"],
    ["0", 1, "Digit0"], ["-", 1, "Minus"], ["=", 1, "Equal"], ["Backspace", 2, "Backspace"], ["`", 1, "Backquote"]],
  [["Tab", 1.5, "Tab"], ["Q", 1, "KeyQ"], ["W", 1, "KeyW"], ["E", 1, "KeyE"], ["R", 1, "KeyR"], ["T", 1, "KeyT"],
    ["Y", 1, "KeyY"], ["U", 1, "KeyU"], ["I", 1, "KeyI"], ["O", 1, "KeyO"], ["P", 1, "KeyP"],
    ["[", 1, "BracketLeft"], ["]", 1, "BracketRight"], ["\\", 1.5, "Backslash"], ["Del", 1, "Delete"]],
  [["Caps", 1.75, "CapsLock"], ["A", 1, "KeyA"], ["S", 1, "KeyS"], ["D", 1, "KeyD"], ["F", 1, "KeyF"],
    ["G", 1, "KeyG"], ["H", 1, "KeyH"], ["J", 1, "KeyJ"], ["K", 1, "KeyK"], ["L", 1, "KeyL"],
    [";", 1, "Semicolon"], ["'", 1, "Quote"], ["Enter", 2.25, "Enter"], ["PgUp", 1, "PageUp"]],
  [["Shift", 2.25, "ShiftLeft"], ["Z", 1, "KeyZ"], ["X", 1, "KeyX"], ["C", 1, "KeyC"], ["V", 1, "KeyV"],
    ["B", 1, "KeyB"], ["N", 1, "KeyN"], ["M", 1, "KeyM"], [",", 1, "Comma"], [".", 1, "Period"],
    ["/", 1, "Slash"], ["Shift", 1.75, "ShiftRight"], ["↑", 1, "ArrowUp"], ["PgDn", 1, "PageDown"]],
  [["Ctrl", 1.25, "ControlLeft"], ["Win", 1.25, "MetaLeft"], ["Alt", 1.25, "AltLeft"], ["Space", 6.25, "Space"],
    ["Alt", 1, "AltRight"], ["Fn", 1, null], ["Ctrl", 1, "ControlRight"], ["←", 1, "ArrowLeft"],
    ["↓", 1, "ArrowDown"], ["→", 1, "ArrowRight"]],
];

// Short names used in shortcut hints ("Fn + Left Shift"), where a bare "Shift" is ambiguous.
const HINT_NAMES = { 45: "Left Shift", 56: "Right Shift", 59: "Left Ctrl", 61: "Left Alt", 63: "Right Alt", 65: "Right Ctrl" };

// Physical keycap colour group on a NiZ Plum 68 (for two-tone alpha/modifier + Esc/Enter accents).
const MOD_KEYS = new Set([14, 15, 16, 30, 31, 44, 45, 56, 57, 58, 59, 60, 61, 63, 64, 65, 66, 67, 68]);
const capRole = (n) => (n === 1 ? "esc" : n === 43 ? "enter" : MOD_KEYS.has(n) ? "mod" : "alpha");

/** @type {{n: number, legend: string, hint: string, code: string|null, cap: string, x: number, y: number, w: number}[]} */
export const KEYS = [];
let n = 1;
ROWS.forEach((row, y) => {
  let x = 0;
  for (const [legend, w, code] of row) {
    KEYS.push({ n, legend, hint: HINT_NAMES[n] || legend, code, cap: capRole(n), x, y, w });
    x += w;
    n++;
  }
});

/** KeyboardEvent.code -> physical key number */
export const KEY_BY_CODE = new Map(KEYS.filter((k) => k.code).map((k) => [k.code, k.n]));

export const KEY_COUNT = KEYS.length; // 68
export const GRID_WIDTH = 16;
export const GRID_ROWS = ROWS.length;
