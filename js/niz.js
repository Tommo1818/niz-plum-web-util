// WebHID driver for NiZ EC keyboards.
//
// Protocol notes (verified against a Plum 68 Pro S BT, firmware 68pro(S)BT;V1.0.3H;V2.0,
// and cross-checked with NiZ's 68ECHWI.dll and nizctl):
//  - Config channel is HID interface 1, usage page 0x8C ("Program"), 64-byte reports, no report ID.
//  - Requests: data[0] = 0x00, data[1] = opcode, rest is payload.
//  - Multi-packet replies end with a packet whose data[0] != 0 (0xF6 for keymaps, 0xE6 for counters).
//
//   0xF9  read version      -> 1 packet: [00 F9 "68pro(S)BT;V1.0.3H;V2.0;" 00...]
//   0xF2  read keymap       -> one packet per key: [00 F0 layer key type active code ...], then F6...
//   0xF1  keymap write start
//   0xF0  keymap write record (same layout as the read record)
//   0xF6  keymap write end  -> data[1..63] = 0xF6
//   0xE3  read press counters -> [00 E3 size u32le...] x N, then E6...
//   0xE2  read per-key backlight -> [00 E0 len bytes...] x N (204 bytes = 68 keys x RGB), then E6...
//   0xE1  backlight write start; 0xE0 chunks [00 E0 len bytes...]; end = 64 x 0xE6.
//         (Write sequence taken from NiZ's 68ECHWI.dll; not verified on a backlit keyboard.)
//
// Dynamic rapid trigger (from NiZ's 68pro.exe / 68proHWI.dll v1.0.5, the Plum 68 Pro's own app):
//   0xD3  read trigger table -> [00 D4 len bytes...] x N (204 bytes = 68 keys x 3), then D1...
//   0xD2  trigger write start; 0xD4 chunks [00 D4 len bytes...]; end = 64 x 0xD1.
//         Per key: [upper limit, lower limit, threshold], limits in 0.1 mm (upper 8-28, lower 10-30),
//         threshold index 0-4 = 0.3-0.7 mm. Factory: 10, 25, 0 (1.0 mm / 2.5 mm / 0.3 mm).
//   0xCF  live key travel: request [00 CF key 00...] -> reply [00 CF key depth ...],
//         depth in 0.1 mm (0-40). Read-only; ~500 polls/s over USB.

export const NIZ_VENDOR_ID = 0x0483;
export const LIGHT_BYTES = 204;
export const NIZ_USAGE_PAGE = 0x8c;

const OP = {
  VERSION: 0xf9,
  KEYMAP_READ: 0xf2,
  KEYMAP_START: 0xf1,
  KEYMAP_RECORD: 0xf0,
  KEYMAP_END: 0xf6,
  COUNTER_READ: 0xe3,
  LIGHT_READ: 0xe2,
  LIGHT_START: 0xe1,
  LIGHT_DATA: 0xe0,
  LIGHT_END: 0xe6,
  TRIGGER_READ: 0xd3,
  TRIGGER_START: 0xd2,
  TRIGGER_DATA: 0xd4,
  TRIGGER_END: 0xd1,
  KEY_LOCK: 0xd9,
  CALIB_INIT: 0xdb,
  CALIB_PRESS: 0xdd,
  TRAVEL: 0xcf,
};

export const TRIGGER_BYTES = 204;
/** Valid ranges, as enforced by NiZ's own app. */
export const TRIGGER_LIMITS = {
  upper: { min: 8, max: 28 },   // 0.8 - 2.8 mm
  lower: { min: 10, max: 30 },  // 1.0 - 3.0 mm
  threshold: { min: 0, max: 4 }, // index: 0.3 - 0.7 mm
};
export const thresholdMm = (index) => 0.3 + 0.1 * index;

const REPORT_SIZE = 64;

export function isSupported() {
  return typeof navigator !== "undefined" && "hid" in navigator;
}

/** A single keymap entry exactly as the keyboard reported it. */
export class KeyRecord {
  /** @param {Uint8Array} raw 64-byte read record */
  constructor(raw) {
    this.raw = raw;
  }
  get layer() { return this.raw[2]; }
  get key() { return this.raw[3]; }
  /** 0 = plain key. Other values are macros / combos, which span several packets. */
  get type() { return this.raw[4]; }
  get active() { return this.raw[5] !== 0; }
  get code() { return this.active ? this.raw[6] : 0; }

  /** Copy of this record with a new keycode; every other byte is preserved. */
  withCode(code) {
    const raw = this.raw.slice();
    raw[5] = code === 0 ? 0 : 1;
    raw[6] = code;
    return new KeyRecord(raw);
  }

  toHex() {
    return Array.from(this.raw, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  static fromHex(hex) {
    const raw = new Uint8Array(REPORT_SIZE);
    for (let i = 0; i < REPORT_SIZE; i++) raw[i] = parseInt(hex.substr(i * 2, 2), 16);
    return new KeyRecord(raw);
  }
}

export class NizKeyboard extends EventTarget {
  /** @param {HIDDevice} device */
  constructor(device) {
    super();
    this.device = device;
    this.busy = Promise.resolve();
    this.listener = null;
    this.onReport = (e) => this.listener?.(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
  }

  static async request() {
    const devices = await navigator.hid.requestDevice({
      filters: [{ vendorId: NIZ_VENDOR_ID, usagePage: NIZ_USAGE_PAGE }],
    });
    return devices.length ? NizKeyboard.open(devices[0]) : null;
  }

  /** Reconnect to a keyboard the user already granted, without a prompt. */
  static async reconnect() {
    const devices = await navigator.hid.getDevices();
    const dev = devices.find((d) =>
      d.vendorId === NIZ_VENDOR_ID && d.collections.some((c) => c.usagePage === NIZ_USAGE_PAGE));
    return dev ? NizKeyboard.open(dev) : null;
  }

  static async open(device) {
    if (!device.opened) await device.open();
    const kb = new NizKeyboard(device);
    device.addEventListener("inputreport", kb.onReport);
    return kb;
  }

  get name() { return this.device.productName || "NiZ keyboard"; }
  get productId() { return this.device.productId; }

  async close() {
    this.device.removeEventListener("inputreport", this.onReport);
    if (this.device.opened) await this.device.close();
  }

  /** Runs one exchange at a time, so replies can't interleave. */
  exclusive(fn) {
    const run = this.busy.then(fn, fn);
    this.busy = run.catch(() => {});
    return run;
  }

  async send(op, payload = []) {
    const data = new Uint8Array(REPORT_SIZE);
    data[1] = op;
    data.set(payload.slice(0, REPORT_SIZE - 2), 2);
    await this.device.sendReport(0, data);
  }

  async sendRaw(data) {
    await this.device.sendReport(0, data);
  }

  /**
   * Send a request and collect reply packets.
   * @param {number} op
   * @param {(p: Uint8Array) => "keep" | "skip" | "done"} classify
   */
  transact(op, classify, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const packets = [];
      let timer;
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          this.listener = null;
          reject(new Error(`Keyboard did not answer (command 0x${op.toString(16)}).`));
        }, timeoutMs);
      };
      this.listener = (p) => {
        const verdict = classify(p);
        if (verdict === "skip") return;
        arm();
        if (verdict === "keep") packets.push(p.slice());
        if (verdict === "done") {
          clearTimeout(timer);
          this.listener = null;
          resolve(packets);
        }
      };
      arm();
      this.send(op).catch((err) => {
        clearTimeout(timer);
        this.listener = null;
        reject(err);
      });
    });
  }

  /** @returns {Promise<string>} e.g. "68pro(S)BT;V1.0.3H;V2.0;" */
  version() {
    return this.exclusive(async () => {
      let text = "";
      await this.transact(OP.VERSION, (p) => {
        if (p[0] !== 0 || p[1] !== OP.VERSION) return "skip";
        const end = p.indexOf(0, 2);
        text = new TextDecoder("latin1").decode(p.subarray(2, end === -1 ? undefined : end));
        return "done";
      });
      return text;
    });
  }

  /**
   * @returns {Promise<{records: KeyRecord[], hasMacros: boolean}>} every key on every layer,
   *   in the order the keyboard sent them. Macro keys span extra packets whose format isn't
   *   decoded yet; when any are present, hasMacros is true and writing is refused.
   */
  readKeymap() {
    return this.exclusive(async () => {
      const packets = await this.transact(OP.KEYMAP_READ, (p) => {
        if (p[0] === OP.KEYMAP_END) return "done";
        return p[0] === 0 ? "keep" : "skip";
      });
      const records = packets.filter((p) => p[1] === OP.KEYMAP_RECORD).map((p) => new KeyRecord(p));
      const hasMacros = records.length !== packets.length || records.some((r) => r.type !== 0);
      return { records, hasMacros };
    });
  }

  /** @returns {Promise<number[]>} lifetime press count per physical key (index = key number - 1) */
  readCounters() {
    return this.exclusive(async () => {
      const packets = await this.transact(OP.COUNTER_READ, (p) => {
        if (p[0] === 0 && p[1] === OP.COUNTER_READ) return "keep";
        if (p[0] !== 0) return "done";
        return "skip";
      });
      const counts = [];
      for (const p of packets) {
        const view = new DataView(p.buffer, p.byteOffset, p.byteLength);
        const n = Math.min(Math.floor(p[2] / 4), 15);
        for (let i = 0; i < n; i++) counts.push(view.getUint32(3 + i * 4, true));
      }
      return counts;
    });
  }

  /** @returns {Promise<Uint8Array>} 204 bytes: R,G,B for each of the 68 keys */
  readLighting() {
    return this.exclusive(async () => {
      const packets = await this.transact(OP.LIGHT_READ, (p) => {
        if (p[1] === OP.LIGHT_DATA) return "keep";
        if (p[1] === OP.LIGHT_END) return "done";
        return "skip";
      });
      const out = new Uint8Array(LIGHT_BYTES);
      let pos = 0;
      for (const p of packets) {
        const n = Math.min(p[2], 61, LIGHT_BYTES - pos);
        out.set(p.subarray(3, 3 + n), pos);
        pos += n;
      }
      if (pos !== LIGHT_BYTES) throw new Error(`Backlight data was ${pos} bytes, expected ${LIGHT_BYTES}.`);
      return out;
    });
  }

  /** UNTESTED on hardware: mirrors NiZ's setKeyboardLightArea. @param {Uint8Array} bytes 204 bytes */
  writeLighting(bytes) {
    if (bytes.length !== LIGHT_BYTES) throw new Error("Backlight data must be 204 bytes.");
    return this.exclusive(async () => {
      await this.send(OP.LIGHT_START);
      for (let pos = 0; pos < LIGHT_BYTES; pos += 61) {
        const chunk = bytes.subarray(pos, Math.min(pos + 61, LIGHT_BYTES));
        const data = new Uint8Array(REPORT_SIZE);
        data[1] = OP.LIGHT_DATA;
        data[2] = chunk.length;
        data.set(chunk, 3);
        await this.sendRaw(data);
      }
      await this.sendRaw(new Uint8Array(REPORT_SIZE).fill(OP.LIGHT_END));
    });
  }

  /** Read a 204-byte block sent as [00 dataOp len bytes...] chunks ending with endOp. */
  readBlock(requestOp, dataOp, endOp, size) {
    return this.exclusive(async () => {
      const packets = await this.transact(requestOp, (p) => {
        if (p[1] === dataOp) return "keep";
        if (p[1] === endOp || p[0] === endOp) return "done";
        return "skip";
      });
      const out = new Uint8Array(size);
      let pos = 0;
      for (const p of packets) {
        const n = Math.min(p[2], 61, size - pos);
        out.set(p.subarray(3, 3 + n), pos);
        pos += n;
      }
      if (pos !== size) throw new Error(`Expected ${size} bytes from the keyboard, got ${pos}.`);
      return out;
    });
  }

  /** Write a block: [00 startOp], then [00 dataOp len bytes...] chunks of 61, then 64 x endOp. */
  writeBlock(startOp, dataOp, endOp, bytes) {
    return this.exclusive(async () => {
      await this.send(startOp);
      for (let pos = 0; pos < bytes.length; pos += 61) {
        const chunk = bytes.subarray(pos, Math.min(pos + 61, bytes.length));
        const data = new Uint8Array(REPORT_SIZE);
        data[1] = dataOp;
        data[2] = chunk.length;
        data.set(chunk, 3);
        await this.sendRaw(data);
      }
      await this.sendRaw(new Uint8Array(REPORT_SIZE).fill(endOp));
    });
  }

  /** @returns {Promise<Uint8Array>} 204 bytes: [upper, lower, threshold] for each of the 68 keys */
  readTrigger() {
    return this.readBlock(OP.TRIGGER_READ, OP.TRIGGER_DATA, OP.TRIGGER_END, TRIGGER_BYTES);
  }

  /** Mirrors NiZ's writeKeyTriggerToDev. Values are range-checked first. @param {Uint8Array} bytes */
  writeTrigger(bytes) {
    if (bytes.length !== TRIGGER_BYTES) return Promise.reject(new Error("Trigger data must be 204 bytes."));
    for (let i = 0; i < 68; i++) {
      const [u, l, t] = bytes.subarray(i * 3, i * 3 + 3);
      const L = TRIGGER_LIMITS;
      if (u < L.upper.min || u > L.upper.max || l < L.lower.min || l > L.lower.max || t > L.threshold.max || u >= l) {
        return Promise.reject(new Error(`Key ${i + 1} has out-of-range trigger values (${u}, ${l}, ${t}).`));
      }
    }
    return this.writeBlock(OP.TRIGGER_START, OP.TRIGGER_DATA, OP.TRIGGER_END, bytes);
  }

  /** Lock or unlock normal key output on the keyboard (used during calibration). */
  keyLock(locked = true) {
    return this.exclusive(() => this.send(OP.KEY_LOCK, locked ? [] : [1]));
  }

  /**
   * Initial (resting) capacitance calibration. Hands must be completely off the keyboard.
   * Wait ~3 s after sending for the firmware to finish sampling the baseline.
   */
  calibInit() {
    return this.exclusive(() => this.send(OP.CALIB_INIT));
  }

  /**
   * Press (bottom-out) calibration for whichever key(s) are currently held all the way down.
   * Waits briefly for the keyboard's acknowledgement packet (if any).
   */
  calibPress(timeoutMs = 1000) {
    return this.exclusive(() => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listener = null; resolve(false); }, timeoutMs);
      this.listener = () => {
        clearTimeout(timer);
        this.listener = null;
        resolve(true);
      };
      this.send(OP.CALIB_PRESS).catch((e) => {
        clearTimeout(timer);
        this.listener = null;
        reject(e);
      });
    }));
  }

  /**
   * Live key depth, in 0.1 mm (0 = at rest, ~40 = bottomed out). Kept lightweight because it's
   * polled hundreds of times a second.
   * @param {number} key physical key number 1-68
   */
  readTravel(key, timeoutMs = 120) {
    return this.exclusive(() => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listener = null; reject(new Error("Keyboard did not answer the travel request.")); }, timeoutMs);
      this.listener = (p) => {
        if (p[1] !== OP.TRAVEL || p[2] !== key) return;
        clearTimeout(timer);
        this.listener = null;
        resolve(p[3]);
      };
      const data = new Uint8Array(REPORT_SIZE);
      data[1] = OP.TRAVEL;
      data[2] = key;
      this.device.sendReport(0, data).catch((e) => { clearTimeout(timer); this.listener = null; reject(e); });
    }));
  }

  /**
   * Write a complete keymap. The keyboard replaces its whole keymap, so `records` must
   * contain every layer and key (as returned by readKeymap, with edits applied).
   * @param {KeyRecord[]} records
   * @param {(done: number, total: number) => void} [progress]
   */
  writeKeymap(records, progress) {
    return this.exclusive(async () => {
      if (records.some((r) => r.type !== 0)) {
        throw new Error("This keymap contains macros, which this tool can't write safely yet.");
      }
      await this.send(OP.KEYMAP_START);
      for (let i = 0; i < records.length; i++) {
        const data = records[i].raw.slice();
        data[0] = 0;
        data[1] = OP.KEYMAP_RECORD;
        await this.sendRaw(data);
        if (progress && (i % 17 === 0 || i === records.length - 1)) progress(i + 1, records.length);
      }
      const end = new Uint8Array(REPORT_SIZE).fill(OP.KEYMAP_END);
      end[0] = 0;
      await this.sendRaw(end);
    });
  }
}
