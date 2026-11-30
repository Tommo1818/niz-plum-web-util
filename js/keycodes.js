// Keycode table for NiZ EC keyboards.
//
// Codes 0-134 follow nizctl (github.com/NickCao/nizctl, MIT). Codes 135-187 follow the
// function list and "Function Notes" in NiZ's "68pro(S)BT Programming Software" v1.0.5, the
// app made for this keyboard (an older 68EC app numbers 179-181 differently). Codes 198 and
// 207 sit on the factory Fn layer (Fn + Shift) but aren't named anywhere in NiZ's software.

/** @typedef {{label: string, name: string, cat: string, desc?: string, hold?: boolean}} KeyInfo */

const C = {
  letter: "Letters",
  number: "Numbers & symbols",
  mod: "Modifiers",
  nav: "Navigation & editing",
  fkey: "Function keys",
  numpad: "Numpad",
  media: "Media & system",
  mouse: "Mouse keys",
  light: "Lighting",
  kb: "Keyboard settings",
  conn: "Connection",
  layer: "Layers",
  none: "Other",
};
export const CATEGORIES = C;

/** @type {Record<number, KeyInfo>} */
const T = {};
const add = (code, label, name, cat, desc, hold) => {
  T[code] = { label, name, cat, ...(desc ? { desc } : {}), ...(hold ? { hold: true } : {}) };
};

add(0, "", "Not set", C.none, "Nothing assigned to this key.");
add(1, "Esc", "Escape", C.nav);
for (let i = 1; i <= 12; i++) add(1 + i, `F${i}`, `F${i}`, C.fkey);
add(14, "`", "Grave / tilde", C.number);
"1234567890".split("").forEach((d, i) => add(15 + i, d, d, C.number));
add(25, "-", "Minus", C.number);
add(26, "=", "Equals", C.number);
add(27, "Bksp", "Backspace", C.nav);
add(28, "Tab", "Tab", C.nav);
"QWERTYUIOP".split("").forEach((l, i) => add(29 + i, l, l, C.letter));
add(39, "[", "Left bracket", C.number);
add(40, "]", "Right bracket", C.number);
add(41, "\\", "Backslash", C.number);
add(42, "Caps", "Caps Lock", C.mod);
"ASDFGHJKL".split("").forEach((l, i) => add(43 + i, l, l, C.letter));
add(52, ";", "Semicolon", C.number);
add(53, "'", "Quote", C.number);
add(54, "Enter", "Enter", C.nav);
add(55, "Shift", "Left Shift", C.mod);
"ZXCVBNM".split("").forEach((l, i) => add(56 + i, l, l, C.letter));
add(63, ",", "Comma", C.number);
add(64, ".", "Period", C.number);
add(65, "/", "Slash", C.number);
add(66, "Shift", "Right Shift", C.mod);
add(67, "Ctrl", "Left Ctrl", C.mod);
add(68, "Win", "Left Win / Cmd", C.mod);
add(69, "Alt", "Left Alt / Option", C.mod);
add(70, "Space", "Space", C.nav);
add(71, "Alt", "Right Alt", C.mod);
add(72, "Win", "Right Win / Cmd", C.mod);
add(73, "Menu", "Menu / Application", C.mod);
add(74, "Ctrl", "Right Ctrl", C.mod);
add(75, "Wake", "System wake", C.media);
add(76, "Sleep", "System sleep", C.media);
add(77, "Power", "System power", C.media);
add(78, "PrtSc", "Print Screen", C.nav);
add(79, "ScrLk", "Scroll Lock", C.nav);
add(80, "Pause", "Pause / Break", C.nav);
add(81, "Ins", "Insert", C.nav);
add(82, "Home", "Home", C.nav);
add(83, "PgUp", "Page Up", C.nav);
add(84, "Del", "Delete", C.nav);
add(85, "End", "End", C.nav);
add(86, "PgDn", "Page Down", C.nav);
add(87, "↑", "Up arrow", C.nav);
add(88, "←", "Left arrow", C.nav);
add(89, "↓", "Down arrow", C.nav);
add(90, "→", "Right arrow", C.nav);
add(91, "NumLk", "Num Lock", C.numpad);
add(92, "KP /", "Keypad /", C.numpad);
add(93, "KP *", "Keypad *", C.numpad);
[7, 8, 9, 4, 5, 6, 1, 2, 3, 0].forEach((d, i) => add(94 + i, `KP ${d}`, `Keypad ${d}`, C.numpad));
add(104, "KP .", "Keypad .", C.numpad);
add(105, "KP -", "Keypad -", C.numpad);
add(106, "KP +", "Keypad +", C.numpad);
add(107, "KP ⏎", "Keypad Enter", C.numpad);
add(108, "⏭", "Next track", C.media);
add(109, "⏮", "Previous track", C.media);
add(110, "⏹", "Stop media", C.media);
add(111, "⏯", "Play / pause", C.media);
add(112, "Mute", "Mute", C.media);
add(113, "Vol+", "Volume up", C.media);
add(114, "Vol−", "Volume down", C.media);
add(115, "Media", "Open media player", C.media);
add(116, "Mail", "Open e-mail", C.media);
add(117, "Calc", "Open calculator", C.media);
add(118, "PC", "Open My Computer", C.media);
add(119, "Search", "Browser search", C.media);
add(120, "WHome", "Browser home", C.media);
add(121, "Back", "Browser back", C.media);
add(122, "Fwd", "Browser forward", C.media);
add(123, "WStop", "Browser stop", C.media);
add(124, "Refr", "Browser refresh", C.media);
add(125, "Fav", "Browser favourites", C.media);

add(126, "M ←", "Mouse move left", C.mouse, "Moves the mouse cursor while held.");
add(127, "M →", "Mouse move right", C.mouse, "Moves the mouse cursor while held.");
add(128, "M ↑", "Mouse move up", C.mouse, "Moves the mouse cursor while held.");
add(129, "M ↓", "Mouse move down", C.mouse, "Moves the mouse cursor while held.");
add(130, "LClk", "Left click", C.mouse);
add(131, "RClk", "Right click", C.mouse);
add(132, "MClk", "Middle click", C.mouse);
add(133, "Whl↑", "Scroll up", C.mouse);
add(134, "Whl↓", "Scroll down", C.mouse);
add(184, "2Clk", "Left double-click", C.mouse);
add(157, "M cont", "Mouse keys: continuous move setting", C.mouse,
  "Adjusts mouse-key movement. Hold for 0.5 s; the indicator flashes 1–6 times to show the level.", true);
add(158, "M step", "Mouse keys: step move setting", C.mouse,
  "Adjusts mouse-key movement. Hold for 0.5 s; the indicator flashes 1–6 times to show the level.", true);
add(173, "M acc", "Mouse keys: acceleration setting", C.mouse,
  "Sets how far the cursor jumps when accelerating (10 / 15 / 20 / 25 / 30 / 35 px). Hold for 0.5 s; the indicator flashes 1–6 times. Default 25 px.", true);
add(183, "M fast", "Mouse keys: accelerate", C.mouse, "Hold with a mouse-move key to move the cursor faster.");

add(135, "Light", "Backlight on / off", C.light);
add(136, "L Rec", "Backlight macro", C.light, "Record or play a custom lighting pattern.");
add(137, "Effect", "Next lighting effect", C.light);
add(138, "E Col", "Effect colour", C.light, "Cycles the colour of the current lighting effect.");
add(139, "E Off", "Exit lighting effect", C.light);
add(140, "Rsvd", "Reserved (140)", C.light);
add(141, "Rsvd", "Reserved (141)", C.light);
add(142, "Spd−", "Effect speed down", C.light);
add(143, "Spd+", "Effect speed up", C.light);
add(144, "Bri−", "Brightness down", C.light);
add(145, "Bri+", "Brightness up", C.light);
add(146, "Dir", "Effect direction", C.light);
add(147, "Rsvd", "Reserved (147)", C.light);
add(148, "BgCol", "Background colour", C.light, "Cycles the base colour shown behind effects.");
for (let i = 0; i < 6; i++) add(160 + i, `LR${i + 1}`, `Backlight record ${i + 1}`, C.light);

add(149, "Trig", "Trigger point (High / Fit / Low)", C.kb,
  "Cycles the trigger point: High (indicator flashes once), Fit (twice), Low (three times). Remembered after power-off. The Actuation tab shows where keys actually register.", true);
add(150, "KLock", "Keyboard lock", C.kb, "Locks every key (the lock light turns on); press again to unlock. Not remembered after power-off.", true);
add(151, "Rsvd", "Reserved (151)", C.kb);
add(152, "Ctl⇄Cap", "Swap Caps Lock / Left Ctrl", C.kb,
  "Hold 3 s. The indicator flashes twice when swapped, once when back to normal.", true);
add(153, "WinLk", "Win + Menu key lock", C.kb,
  "Hold 3 s to lock the Windows and Menu keys (Win-lock light on) so they can't pop you out of games. Hold again to unlock. Not available in Mac mode.", true);
add(154, "Hz", "USB report rate", C.kb,
  "Cycles the USB report rate: 1 / 2 / 4 / 8 kHz (indicator flashes 1–4 times). Default 8 kHz.", true);
add(155, "Win⇄Mac", "Windows / Mac mode", C.kb,
  "Hold 3 s. One flash = Windows, two flashes = Mac. NiZ's own app can't connect while the keyboard is in Mac mode.", true);
add(159, "Prog", "Office / Program 1–3 switch", C.kb,
  "Cycles Office (factory layout; the M light stays on 3 s) → Program 1 (M flashes once) → Program 2 (twice) → Program 3 (three times). Remembered after power-off.", true);
add(185, "Mac fn", "Mac fn", C.kb, "Acts like the fn key on a Mac keyboard (F1–F12 media functions). Only works in Mac mode.");
add(186, "Scr−", "Screen brightness down", C.media, "Not supported on Windows 7 or with some graphics cards.");
add(187, "Scr+", "Screen brightness up", C.media, "Not supported on Windows 7 or with some graphics cards.");
add(171, "Game", "Game mode", C.kb,
  "Faster scanning and response, at the cost of more power. Indicator flashes once.", true);
add(172, "ECO", "ECO mode", C.kb,
  "Power-saving mode for long battery life on Bluetooth. Slightly slower scanning. Indicator flashes once.", true);
add(174, "Rpt", "Key repeat rate", C.kb,
  "Cycles how fast a held key repeats (×1, ×2, ×4, ×8). The indicator flashes 1–4 times.", true);
add(175, "Resp", "Key response delay", C.kb,
  "Cycles the response delay (500 / 300 / 100 ms). The indicator flashes 1–3 times.", true);
add(177, "Bs⇄\\", "Swap Backspace / Backslash", C.kb, "Hold 3 s. The indicator flashes twice when swapped, once when back to normal.", true);
add(178, "Sleep⏱", "Auto-shutdown timer", C.kb, "Changes how long the keyboard waits before sleeping on battery.", true);
add(179, "Rsvd", "Reserved (179)", C.kb);
add(176, "Batt", "Battery check", C.conn,
  "On Bluetooth (unplugged), hold 3 s: the U I O P lights show the battery level, 1–4 bars.", true);

// NiZ calls these RightFN (156) and LeftFN (166). The Plum's only Fn key, right of the
// spacebar, is 156 and opens the profile's 2nd layer; 166 opens the 3rd.
add(156, "Fn", "Fn", C.layer, "Hold to use the Fn layer. This is the keyboard's normal Fn key.");
add(166, "Fn2", "Fn2", C.layer, "Hold to use the Fn2 layer, a spare layer you can fill with anything.");

add(167, "USB⇄BT", "Wired / wireless switch", C.conn,
  "While plugged in, switches between sending keystrokes over USB and over Bluetooth.", true);
const bt = (n, leds) => `Hold 3 s to pair a new device (${leds} flash slowly). Tap to reconnect (${leds} flash fast). Once connected, the light stays on for 5 s.`;
add(168, "BT1", "Bluetooth device 1", C.conn, bt(1, "BT1 light"), true);
add(169, "BT2", "Bluetooth device 2", C.conn, bt(2, "BT2 light"), true);
add(170, "BT3", "Bluetooth device 3", C.conn, bt(3, "BT1 + BT3 lights"), true);
add(180, "BT4", "Bluetooth device 4", C.conn, bt(4, "BT1 + BT2 lights"), true);
add(181, "BT5", "Bluetooth device 5", C.conn, bt(5, "BT2 + BT3 lights"), true);
add(182, "2.4G", "Low-latency 2.4 GHz receiver", C.conn,
  "For NiZ's USB wireless receiver. Hold 3 s to pair (BT3 light flashes slowly); tap to reconnect.", true);

/** @param {number} code @returns {KeyInfo} */
export function keyInfo(code) {
  if (T[code]) return T[code];
  return {
    label: `0x${code.toString(16).toUpperCase().padStart(2, "0")}`,
    name: `Unknown function (code ${code})`,
    cat: C.none,
    desc: "Newer firmware function that no known source names yet. Try it on the keyboard to see what it does.",
    unknown: true,
  };
}

/** All assignable codes, for the key picker. */
export function allKeys() {
  return Object.entries(T)
    .map(([code, info]) => ({ code: Number(code), ...info }))
    .filter((k) => !k.name.startsWith("Reserved"));
}
