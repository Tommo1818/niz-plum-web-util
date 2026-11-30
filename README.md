<img src="assets/icon.svg" width="64" height="64" alt="">

# Plum 68 Utility

An unofficial, browser-based configurator and guide for the **NiZ Plum 68 Pro S BT**, and likely other NiZ
EC keyboards. It replaces NiZ's Windows-only "68EC Programming Software" with a clearer UI. Nothing to install;
it runs in Chrome or Edge.

## Features

- **Keymap viewer and editor:** see every key on the Base, Fn and Fn2 layers of all three profiles, click a key to
  remap it, then write the changes to the keyboard. A backup downloads before every write.
- **Actuation:** a live key-travel visual driven by your real key presses (cross-section, depth trace, press
  timeline, taps/sec and re-press meters), on-keyboard steps for the trigger point, a rapid-trigger preview, and a
  tap-test lab for working out what the unidentified Fn functions do.
- **Lighting (untested):** paint per-key backlight colours and write them to the keyboard.
- **Shortcuts:** a cheat sheet built from *your* keyboard's Fn layer, explaining what each Fn combo does
  (trigger point, Bluetooth slots, Game/ECO mode, mouse keys…). Works without connecting, using the factory layout.
- **Key stats:** the keyboard's lifetime press counter for every key, as a heatmap.
- **Guide:** plain-English explanations of layers, profiles, trigger point, Bluetooth and recovery.

## Using it

1. Open the site in Chrome or Edge on a desktop computer.
2. Plug the keyboard in with the USB cable. Configuration doesn't work over Bluetooth.
3. Click **Connect keyboard** and pick the entry for your keyboard.

## Running locally

WebHID needs a secure context, and `localhost` counts:

```sh
python -m http.server 8000
# then open http://localhost:8000
```

There's no build step. The site is plain HTML, CSS and ES modules.

## Publishing on GitHub Pages

Push to GitHub, then go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, and select
`main` / `/ (root)`. The `.nojekyll` file makes Pages serve the files as-is.

## Protocol

The keyboard exposes a vendor HID interface (interface 1, usage page `0x8C`) with 64-byte reports and no report ID.
Requests are `[0x00, opcode, payload…]`.

| Opcode | Meaning | Reply |
|---|---|---|
| `F9` | Firmware version | `00 F9 "68pro(S)BT;V1.0.3H;V2.0;"` |
| `F2` | Read keymap | One `00 F0 layer key type active code …` per key, then `F6 F6 …` |
| `F1` | Begin keymap write | none |
| `F0` | Keymap record (same layout as the read reply) | none |
| `F6` | End keymap write (`00 F6 F6 …`) | none |
| `E3` | Read press counters | `00 E3 len u32le×n` packets, then `E6 E6 …` |
| `E2` | Read per-key backlight (68 × RGB = 204 bytes) | `00 E0 len bytes…` packets, then `E6 E6 …` |
| `E1` | Begin backlight write, then `00 E0 len bytes…` chunks, then 64 × `E6` | none (untested on hardware) |
| `D3` | Read dynamic rapid trigger table: 68 × [upper, lower, threshold] | `00 D4 len bytes…` packets, then `D1 D1 …` |
| `D2` | Begin trigger write, then `00 D4 len bytes…` chunks, then 64 × `D1` | none |
| `D9` | Key lock (`00 D9 00`) / unlock (`00 D9 01`) during calibration | none |
| `DB` | Initial resting-baseline calibration (hands off, ~3 s) | none |
| `DD` | Press (bottom-out) calibration for currently held key(s) | ack packet |
| `CF` | Live key travel: `00 CF key` | `00 CF key depth` (depth in 0.1 mm, 0–40) |

Trigger values: upper limit 8–28 and lower limit 10–30 (0.1 mm units), threshold 0–4 meaning 0.3–0.7 mm.
Factory: 10 / 25 / 0. These come from NiZ's `68pro.exe` / `68proHWI.dll` v1.0.5, the app for this
keyboard (on NiZ's Google Drive under "NIZ- DRT-keyboard → Atom68pro software").

The Plum 68 Pro S has 9 layers (3 profiles × Base/Fn/Fn2) of 68 keys. A write replaces the whole keymap, so the
tool always reads first and sends every record back, changing only the edited bytes.

Sources: NiZ's own `68ECHWI.dll` (opcodes and packet layout), [nizctl](https://github.com/NickCao/nizctl) (MIT;
keycode table), and captures from a real Plum 68 Pro S BT. Function names for codes 135–181 come from NiZ's
software. Codes 182, 198 and 207 appear on the factory Fn layer but aren't named anywhere yet.

## Not done yet

- Macros (the multi-packet record format isn't decoded; editing is disabled if macros are present)
- Testing the backlight write on a keyboard that has a backlight
- Testing the rapid trigger write on hardware (the read and live travel are verified)
- Identifying Fn + Left/Right Shift (codes 198 / 207), which NiZ's software doesn't name
- Confirming which profile Office and Program mode use
- Identifying codes 182 / 198 / 207 (possibly rapid trigger)

Not affiliated with NiZ.
