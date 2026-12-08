import type { HmTelemetry, RobotId } from "@/lib/types";
import {
  CFG_DEFAULT, HmCfg, HmCfgNumKey, HomeRef, Pose, SERVO_HOME, SERVO_SAFE_MAX, SERVO_SAFE_MIN,
  clamp, clonePose, deadband, lerp, lerpPose, makeHomePose, quintic, solveWholeBodyIKToAngles,
} from "./kin";
import { GAIT_SLIDERS, HIDDEN_CMDS, IMU_GATE_SLIDERS, PID_PITCH, PID_ROLL, ROLL_SLIDERS } from "./sliders";
import { setUsbLink } from "@/lib/linkWatch";

// Mesin kendali humanoid di web (2026-12-07), porting simulasi_urdf_irl.html:
//  - "sim"   : semua perintah dijalankan engine lokal (replika gerak robto_v3)
//  - "robot" : perintah teks dikirim ke robot lewat server -> Master Board -> ESP-NOW,
//              sudut servo + IMU datang dari telemetri (field `hm`)
//  - "usb"   : Web Serial langsung ke ESP32 robot (@TEL 25 Hz), sama seperti file HTML
// Satu instance (`hm`) untuk seluruh halaman; tidak bergantung pada React.

export type HmSource = "robot" | "sim" | "usb";
export type HmLogKind = "rx" | "tx" | "sim" | "info" | "warn";
export interface HmLogLine {
  id: number;
  text: string;
  kind: HmLogKind;
}
type Side = "L" | "R" | "both";

export interface HmState {
  ch: number[];
  imuPitch: number;
  imuRoll: number;
  imuYaw: number;
  pitchRate: number;
  rollRate: number;
  yawRate: number;
  quat: [number, number, number, number];
  simDisturbPitch: number;
  simDisturbRoll: number;
  simDisturbYaw: number;
  yawHeadTrack: boolean;
  modeLabel: string;
  imuWaitProgress: number;
  imuWaitText: string;
  pose: Pose;
  worldOffsetX: number;
  prevSupportSide: Side;
  prevRelSwingX: number;
  plantedIdeal: Side;
  plantedActual: Side;
  hil: boolean;
  telHz: number;
  lastTelMs: number;
  /** dari telemetri robot (field hm.f / hm.m / hm.n) */
  robotFlags: number;
  robotMode: number;
  robotCycle: number;
}

export const HM_FLAG = { IMU_OK: 1, IMU_SIM: 2, IMU_WAIT: 4, AUTOSTEP: 8, BACKLASH: 16, BUSY: 32, USB: 64, FALLEN: 128 } as const;
export const HM_MODE_NAMES = ["IDLE", "WALK", "WALK_RL", "MARCH", "BALANCE", "BALANCE_CP", "IMU_STREAM"];

const MOTION_RE =
  /^(balance|balance_cp|walk_rl|walk|rl|step|march|r[1-5]|l[1-5]|r12345|l12345|test_rec_f|test_rec_b|test_rec_l|test_rec_r|test_bal_l|test_bal_r|test_hout)$/;
const TELEMETRY_STALE_MS = 1500;
const LOG_MAX = 900;
const LOG_KEEP = 650;

// perintah "<cmd> <angka>" -> kunci cfg
const CMD_TO_KEY = new Map<string, HmCfgNumKey>();
for (const grp of [PID_PITCH, PID_ROLL, ROLL_SLIDERS, GAIT_SLIDERS, IMU_GATE_SLIDERS]) {
  for (const it of grp) if (it.cmd) CMD_TO_KEY.set(it.cmd, it.key);
}
for (const [cmd, key] of HIDDEN_CMDS) CMD_TO_KEY.set(cmd, key);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function initState(): HmState {
  return {
    ch: SERVO_HOME.slice(),
    imuPitch: 0, imuRoll: 0, imuYaw: 0,
    pitchRate: 0, rollRate: 0, yawRate: 0,
    quat: [1, 0, 0, 0],
    simDisturbPitch: 0, simDisturbRoll: 0, simDisturbYaw: 0,
    yawHeadTrack: false,
    modeLabel: "IDLE (HOME)",
    imuWaitProgress: 0,
    imuWaitText: "Gerbang IMU 1,0 s: siap",
    pose: makeHomePose(),
    worldOffsetX: 0,
    prevSupportSide: "both",
    prevRelSwingX: 0,
    plantedIdeal: "both",
    plantedActual: "both",
    hil: false,
    telHz: 0,
    lastTelMs: 0,
    robotFlags: 0,
    robotMode: 0,
    robotCycle: 0,
  };
}

/** Telemetri `hm` (angka bulat berskala) -> satuan asli. */
export function decodeHm(t: HmTelemetry) {
  const at = (a: number[] | undefined, i: number, s: number) => (a && Number.isFinite(a[i]) ? a[i] / s : 0);
  const ch = SERVO_HOME.slice();
  for (let i = 1; i <= 13; i++) if (t.c && Number.isFinite(t.c[i - 1])) ch[i] = t.c[i - 1] / 10;
  return {
    mode: t.m | 0,
    flags: t.f | 0,
    wait: t.w,
    cycle: t.n | 0,
    ch,
    pitch: at(t.a, 0, 100), roll: at(t.a, 1, 100), yaw: at(t.a, 2, 100),
    pitchRate: at(t.r, 0, 10), rollRate: at(t.r, 1, 10), yawRate: at(t.r, 2, 10),
    quat: [t.q?.[0] ?? 10000, t.q?.[1] ?? 0, t.q?.[2] ?? 0, t.q?.[3] ?? 0].map((v) => v / 10000) as [number, number, number, number],
    pel: [at(t.p, 0, 10), at(t.p, 1, 10), at(t.p, 2, 10)],
    footL: [at(t.l, 0, 10), at(t.l, 1, 10), at(t.l, 2, 10)],
    footR: [at(t.k, 0, 10), at(t.k, 1, 10), at(t.k, 2, 10)],
  };
}
export type HmDecoded = ReturnType<typeof decodeHm>;

// Web Serial: tipe minimal (lib DOM TypeScript belum memuatnya)
interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}
interface SerialApi {
  requestPort(): Promise<SerialPortLike>;
}
export const serialApi = (): SerialApi | null =>
  typeof navigator !== "undefined" ? ((navigator as unknown as { serial?: SerialApi }).serial ?? null) : null;

/** Pengirim ke robot lewat server. Kembalikan null kalau terkirim, atau alasan gagal. */
export type RobotSender = (line: string) => string | null;

export class HmEngine {
  cfg: HmCfg = { ...CFG_DEFAULT };
  ref = new HomeRef(this.cfg);
  st: HmState = initState();
  source: HmSource = "sim";
  robotId: RobotId | null = null;
  private robotSend: RobotSender | null = null;

  // engine lokal
  private tok = 0;
  private loopMode = "IDLE";
  private rec = { stepped: false, usedLeft: false, steppedLeft: false, footX: 0, footY: 0, anchorP: 0, anchorR: 0, stableSince: 0 };
  private balFilt = { pelX: 0, pelY: 0, pelZ: 0, bodyP: 0, bodyR: 0, outL: 0, outR: 0 };
  /** Isi integrator suku I balance (°·s), sama dengan balIntPitch/balIntRoll firmware. */
  private balInt = { p: 0, r: 0 };
  /** Firmware robot mengirim ki_p/ki_r di @CFG? null = belum ada @CFG. */
  robotHasKi: boolean | null = null;
  private tier3Busy = false;
  private balTimer: ReturnType<typeof setInterval> | null = null;
  private users = 0;

  // telemetri
  private telCount = 0;
  private telWinStart = 0;

  // USB
  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<string> | null = null;
  usbOpen = false;
  usbBusy = false;

  private tuneTimers = new Map<string, ReturnType<typeof setTimeout>>();

  // log + langganan UI
  log: HmLogLine[] = [];
  private logSeq = 0;
  private subs = new Set<() => void>();
  private version = 0;
  private flushQueued = false;

  // ------------------------------------------------------------------ UI
  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  };
  getVersion = () => this.version;
  /** Tandai ada perubahan untuk UI (digabung per tick). */
  bump() {
    if (this.flushQueued) return;
    this.flushQueued = true;
    setTimeout(() => {
      this.flushQueued = false;
      this.version++;
      for (const fn of this.subs) fn();
    }, 0);
  }

  logLine(text: string, kind: HmLogKind = "info") {
    this.log.push({ id: ++this.logSeq, text, kind });
    if (this.log.length > LOG_MAX) this.log = this.log.slice(-LOG_KEEP);
    this.bump();
  }
  clearLog() {
    this.log = [];
    this.bump();
  }

  /** Data live dari robot asli (USB atau telemetri Master Board). */
  get live(): boolean {
    if (this.source === "usb") return this.usbOpen;
    if (this.source === "robot") return now() - this.st.lastTelMs < TELEMETRY_STALE_MS;
    return false;
  }
  get telemetryAgeMs() {
    return this.st.lastTelMs ? now() - this.st.lastTelMs : Infinity;
  }

  // --------------------------------------------------------- siklus hidup
  /** Dipanggil halaman kendali saat dibuka; loop 50 Hz hanya jalan selama ada pemakai. */
  acquire() {
    this.users++;
    if (!this.balTimer) this.balTimer = setInterval(() => this.balanceTick(), 20);
  }
  release() {
    this.users = Math.max(0, this.users - 1);
    if (this.users === 0) {
      if (this.balTimer) clearInterval(this.balTimer);
      this.balTimer = null;
      this.tok++;
      this.loopMode = "IDLE";
    }
  }

  attachRobot(id: RobotId | null, sender: RobotSender | null) {
    if (id !== this.robotId) {
      this.robotId = id;
      this.st.lastTelMs = 0;
    }
    this.robotSend = sender;
  }

  private robotModeLabel() {
    const m = this.st.robotMode;
    return "IRL: " + (HM_MODE_NAMES[m] ?? `MODE ${m}`);
  }

  /** Mode gerak yang sedang jalan: loop simulasi, atau mode robot dari telemetri. */
  get modeName(): string {
    if (this.source === "sim") return this.loopMode;
    return this.live ? HM_MODE_NAMES[this.st.robotMode] ?? "IDLE" : "";
  }

  /** Mesin simulasi sedang menjalankan gerakan (jalan, balance, uji)? */
  get simBusy(): boolean {
    if (this.source !== "sim") return false;
    return this.loopMode !== "IDLE" || this.tier3Busy || !/^(IDLE|SIMULASI)/.test(this.st.modeLabel);
  }

  setSource(src: HmSource) {
    if (src === this.source) return;
    const prev = this.source;
    if (prev === "usb" && this.usbOpen) void this.disconnectUsb(false);
    this.tok++;
    this.loopMode = "IDLE";
    this.rec.stepped = false;
    this.tier3Busy = false;
    this.source = src;
    this.st.imuWaitProgress = 0;
    if (src === "sim") {
      this.st.modeLabel = "SIMULASI (HOME)";
      this.st.imuWaitText = "Gerbang IMU: siap";
      this.st.pitchRate = this.st.rollRate = this.st.yawRate = 0;
      void this.localMoveSmooth(makeHomePose(), 420, ++this.tok).then(() => {
        if (this.source === "sim") this.st.modeLabel = "IDLE (HOME)";
      });
      this.logLine("[SIMULASI] Perintah sekarang hanya menggerakkan robot di browser.", "info");
    } else if (src === "robot") {
      this.st.modeLabel = this.live ? this.robotModeLabel() : "Menunggu telemetri…";
      this.logLine("[ALAT] Perintah dikirim ke robot lewat Master Board (ESP-NOW).", "info");
    }
    this.bump();
  }

  // ------------------------------------------------------------ perintah
  /** Kirim satu baris perintah robto_v3 ke tujuan aktif. */
  async send(cmd: string, echo = true) {
    const clean = cmd.trim();
    if (!clean) return;
    const lc = clean.toLowerCase();
    if (this.st.hil && MOTION_RE.test(lc)) this.setHil(false, false);
    this.applyCfgFromLine(lc);

    const quiet = clean.startsWith("tel_");
    if (this.source === "usb") {
      if (!this.usbOpen || !this.writer) {
        if (echo) this.logLine(`⚠ USB belum tersambung, "${clean}" tidak terkirim.`, "warn");
        return;
      }
      try {
        await this.writer.write(new TextEncoder().encode(clean + "\n"));
        if (echo && !quiet) this.logLine(`TX > ${clean}`, "tx");
      } catch (err) {
        this.logLine(`[ERROR TX] ${(err as Error).message}`, "warn");
      }
    } else if (this.source === "robot") {
      if (lc === "tel_on" || lc === "tel_off") return; // aliran telemetri radio selalu aktif
      const why = this.robotSend ? this.robotSend(clean) : "tidak ada robot";
      if (why) this.logLine(`⚠ "${clean}" tidak terkirim: ${why}`, "warn");
      else if (echo && !quiet) this.logLine(`TX > ${clean}`, "tx");
    } else {
      if (echo && !quiet) this.logLine(`[SIM] > ${clean}`, "sim");
      void this.handleLocal(clean);
    }
  }

  /** Perubahan cfg yang tersirat di baris perintah (berlaku di semua mode, satu tempat). */
  private applyCfgFromLine(lc: string) {
    const c = this.cfg;
    let ui = true;
    if (lc === "inv_step") c.stepPitchDir = -c.stepPitchDir;
    else if (lc === "inv_step_r") c.stepRollDir = -c.stepRollDir;
    else if (lc === "inv_hiproll_r") c.hipRollDirR = -c.hipRollDirR;
    else if (lc === "inv_hiproll") c.hipRollDirL = -c.hipRollDirL;
    else if (lc === "inv_roll") c.rollDir = -c.rollDir;
    else if (lc === "inv_imu_y") c.imuYawSign = -c.imuYawSign;
    else if (lc === "yaw_head") this.st.yawHeadTrack = !this.st.yawHeadTrack;
    else if (lc === "yaw_zero") this.st.simDisturbYaw = 0;
    else if (lc === "imu_zero") {
      this.st.simDisturbPitch = this.st.simDisturbRoll = this.st.simDisturbYaw = 0;
      this.balInt = { p: 0, r: 0 };
    }
    else if (lc === "imu_wait") c.imu_wait = !c.imu_wait;
    else if (lc === "autostep") c.autostep = !c.autostep;
    else if (lc === "roll_com") c.roll_com = !c.roll_com;
    else if (lc === "bl_on") c.backlashEnabled = true;
    else if (lc === "bl_off") c.backlashEnabled = false;
    else {
      ui = false;
      const m = lc.match(/^([a-z_]+)\s+(-?\d+(?:\.\d+)?)$/);
      if (m && CMD_TO_KEY.has(m[1])) {
        const key = CMD_TO_KEY.get(m[1])!;
        (c as Record<string, number | boolean>)[key] = parseFloat(m[2]);
        if (key === "ankle_h") this.ref.update(c);
        if (key === "ki_p") this.balInt.p = 0;
        if (key === "ki_r") this.balInt.r = 0;
        ui = true;
      }
      const sim = lc.match(/^imu_sim\s+(-?[\d.]+)\s+(-?[\d.]+)(?:\s+(-?[\d.]+))?$/);
      if (sim) {
        this.st.simDisturbPitch = parseFloat(sim[1]) || 0;
        this.st.simDisturbRoll = parseFloat(sim[2]) || 0;
        if (sim[3] !== undefined) this.st.simDisturbYaw = parseFloat(sim[3]) || 0;
        ui = true;
      }
      const sv = lc.match(/^(\d{1,2})\s+(-?\d+(?:\.\d+)?)$/);
      if (sv && this.source === "sim") {
        const ch = parseInt(sv[1], 10);
        if (ch >= 1 && ch <= 13) this.st.ch[ch] = clamp(parseFloat(sv[2]), SERVO_SAFE_MIN[ch], SERVO_SAFE_MAX[ch]);
      }
    }
    if (ui) this.bump();
  }

  /** Slider tuning: nilai langsung dipakai di web, perintah ke alat dikirim berjeda. */
  tune(key: HmCfgNumKey, value: number, cmd: string | null, decimals: number) {
    (this.cfg as Record<string, number | boolean>)[key] = value;
    if (key === "ankle_h") this.ref.update(this.cfg);
    this.bump();
    if (this.source === "sim" && this.loopMode === "IDLE" && !this.st.hil) {
      this.st.ch = solveWholeBodyIKToAngles(this.cfg, this.ref, this.st.pose, false);
    }
    if (!cmd || this.source === "sim") return;
    this.throttled(key, `${cmd} ${value.toFixed(decimals)}`, this.source === "usb" ? 75 : 150);
  }

  /** Slider servo manual "CH SUDUT". */
  setServo(ch: number, deg: number) {
    this.st.ch[ch] = deg;
    if (this.source === "sim") return;
    this.throttled(`ch_${ch}`, `${ch} ${Math.round(deg)}`, this.source === "usb" ? 55 : 120);
  }

  setDisturb(p: number, r: number, y: number) {
    this.st.simDisturbPitch = p;
    this.st.simDisturbRoll = r;
    this.st.simDisturbYaw = y;
    this.bump();
    if (this.source === "sim") return;
    this.throttled("imu_sim", `imu_sim ${p.toFixed(1)} ${r.toFixed(1)} ${y.toFixed(1)}`, 85);
  }

  private throttled(key: string, line: string, delayMs: number) {
    const t = this.tuneTimers.get(key);
    if (t) clearTimeout(t);
    this.tuneTimers.set(
      key,
      setTimeout(() => {
        this.tuneTimers.delete(key);
        void this.send(line, true);
      }, delayMs),
    );
  }

  setHil(enable: boolean, stopRobotFirst = true) {
    this.st.hil = enable;
    this.rec.stepped = false;
    this.tier3Busy = false;
    this.tok++;
    if (enable) {
      if (stopRobotFirst && this.source !== "sim") {
        void this.send("stop", false);
        if (this.source === "usb") setTimeout(() => void this.send("tel_on", false), 150);
      }
      this.logLine(
        ">> [MODE HIL] IMU BNO055 robot sekarang menggerakkan simulasi ideal. Miringkan robot ke kiri/kanan atau depan/belakang.",
        "info",
      );
    } else {
      this.st.modeLabel = this.source === "sim" ? "IDLE (HOME)" : this.live ? this.robotModeLabel() : this.st.modeLabel;
    }
    this.bump();
  }

  /** Tombol STOP / HOME: matikan HIL lalu stop. Selalu boleh. */
  stopAll() {
    this.setHil(false, false);
    void this.send("stop", true);
  }

  // ------------------------------------------------------------ penerima
  /** Telemetri robot dari Master Board (lewat WebSocket server). */
  ingestRobot(id: RobotId, d: HmDecoded) {
    if (id !== this.robotId) return;
    const st = this.st;
    const t = now();
    const wasLive = this.source === "robot" && this.live;
    st.lastTelMs = t;
    this.countTel(t);
    st.robotFlags = d.flags;
    st.robotCycle = d.cycle;
    if (this.source !== "robot") {
      st.robotMode = d.mode;
      return;
    }

    st.imuPitch = d.pitch;
    st.imuRoll = d.roll;
    st.imuYaw = d.yaw;
    st.pitchRate = d.pitchRate;
    st.rollRate = d.rollRate;
    st.yawRate = d.yawRate;
    const n = Math.hypot(...d.quat) || 1;
    st.quat = [d.quat[0] / n, d.quat[1] / n, d.quat[2] / n, d.quat[3] / n];
    if (!st.hil) {
      for (let ch = 1; ch <= 13; ch++) st.ch[ch] = d.ch[ch];
      st.pose.pelvisX = d.pel[0];
      st.pose.pelvisY = d.pel[1];
      st.pose.pelvisZ = d.pel[2];
      st.pose.footL.x = d.footL[0];
      st.pose.footL.y = d.footL[1];
      st.pose.footL.z = d.footL[2];
      st.pose.footR.x = d.footR[0];
      st.pose.footR.y = d.footR[1];
      st.pose.footR.z = d.footR[2];
    }
    // tombol toggle mengikuti keadaan robot sebenarnya
    const c = this.cfg;
    const iw = !!(d.flags & HM_FLAG.IMU_WAIT), as = !!(d.flags & HM_FLAG.AUTOSTEP), bl = !!(d.flags & HM_FLAG.BACKLASH);
    let ui = !wasLive;
    if (c.imu_wait !== iw || c.autostep !== as || c.backlashEnabled !== bl) {
      c.imu_wait = iw;
      c.autostep = as;
      c.backlashEnabled = bl;
      ui = true;
    }
    if (d.mode !== st.robotMode || !wasLive) {
      st.robotMode = d.mode;
      if (!st.hil) st.modeLabel = this.robotModeLabel();
      ui = true;
    }
    if (d.wait !== 255 && d.wait !== undefined) {
      st.imuWaitProgress = clamp(d.wait / 100, 0, 1);
      st.imuWaitText = `IMU robot konstan: ${d.wait}%`;
    }
    if (!wasLive) this.logLine("[ALAT] Telemetri robot diterima.", "info");
    if (ui) this.bump();
  }

  /** Baris keluaran Serial robot (EN_LOG -> MQTT robodu/<id>/log). */
  ingestRobotLog(id: RobotId, lines: string[], dropped?: number) {
    if (id !== this.robotId) return;
    if (dropped && dropped > 0) this.logLine(`… ${dropped} baris log terlewat (antrean master penuh)`, "warn");
    for (const l of lines) this.processLine(l, this.source === "robot");
  }

  private countTel(t: number) {
    if (!this.telWinStart) this.telWinStart = t;
    this.telCount++;
    if (t - this.telWinStart >= 1000) {
      this.st.telHz = Math.round((this.telCount * 1000) / (t - this.telWinStart));
      this.telCount = 0;
      this.telWinStart = t;
    }
  }

  /** @TEL,c1..c13,pitch,roll,pitchRate,rollRate,pelX,pelY,pelZ,footLx,footLz,footRx,footRz[,footLy,footRy,yaw,yawRate,qw,qx,qy,qz] */
  private parseTel(line: string) {
    const parts = line.split(",");
    if (parts.length < 25) return;
    const st = this.st;
    const f = (i: number) => parseFloat(parts[i]) || 0;
    st.imuPitch = f(14);
    st.imuRoll = f(15);
    st.pitchRate = f(16);
    st.rollRate = f(17);
    if (parts.length >= 29) {
      st.imuYaw = f(27);
      st.yawRate = f(28);
    }
    if (parts.length >= 33) {
      let qw = parseFloat(parts[29]);
      if (Number.isNaN(qw)) qw = 1;
      const qx = f(30), qy = f(31), qz = f(32);
      const n = Math.hypot(qw, qx, qy, qz) || 1;
      st.quat = [qw / n, qx / n, qy / n, qz / n];
    }
    if (!st.hil) {
      for (let ch = 1; ch <= 13; ch++) {
        const v = parseFloat(parts[ch]);
        if (!Number.isNaN(v)) st.ch[ch] = v;
      }
      st.pose.pelvisX = f(18);
      st.pose.pelvisY = f(19);
      st.pose.pelvisZ = f(20);
      st.pose.footL.x = f(21);
      st.pose.footL.z = f(22);
      st.pose.footR.x = f(23);
      st.pose.footR.z = f(24);
      if (parts.length >= 27) {
        st.pose.footL.y = f(25);
        st.pose.footR.y = f(26);
      }
    }
    const t = now();
    st.lastTelMs = t;
    this.countTel(t);
  }

  private parseCfg(line: string) {
    const p = line.split(",");
    if (p.length < 33) return;
    const c = this.cfg;
    const f = (i: number) => {
      const v = parseFloat(p[i]);
      return Number.isFinite(v) ? v : 0;
    };
    const flag = (i: number) => parseInt(p[i], 10) === 1;
    c.comback = f(1); c.trunkback = f(2); c.stepx = f(3); c.liftz = f(4);
    c.shifty = f(5); c.wcrouch = f(6); c.lcrouch = f(7); c.pushz = f(8);
    c.tilt = f(9); c.toe = f(10); c.sag = f(11); c.wspeed = f(12);
    c.speed = f(13); c.settle = f(14); c.imu_wait = flag(15);
    c.imu_hold = f(16); c.imu_tol = f(17); c.deadband = f(18);
    c.kp_p = f(19); c.kp_r = f(20); c.kd = f(21);
    c.autostep = flag(22);
    c.rec_trig = f(23); c.rec_step = f(24); c.rec_lift = f(25);
    c.rec_hip = f(26); c.rec_follow = f(27); c.rec_crouch = f(28);
    c.rec_hold = f(29); c.backlashEnabled = flag(30);
    c.bl_roll = f(31); c.bl_pitch = f(32);
    const dir = (i: number) => {
      const v = parseInt(p[i], 10);
      return v === 1 || v === -1 ? v : null;
    };
    if (p.length >= 34) c.stepPitchDir = dir(33) ?? c.stepPitchDir;
    if (p.length >= 43) {
      c.roll_db = f(34); c.kd_r = f(35); c.kp_ar = f(36); c.diff_z = f(37);
      c.body_r = f(38); c.r_preload = f(39); c.rec_trig_r = f(40); c.rec_step_y = f(41);
      c.stepRollDir = dir(42) ?? c.stepRollDir;
    }
    if (p.length >= 44) c.hipRollDirR = dir(43) ?? c.hipRollDirR;
    if (p.length >= 46) {
      c.hipRollDirL = dir(44) ?? c.hipRollDirL;
      c.kp_hout = f(45);
    }
    // Suku I ditambahkan ROBODU 8 Des 2026; firmware lama tidak mengirimnya.
    this.robotHasKi = p.length >= 48;
    if (this.robotHasKi) {
      c.ki_p = f(46);
      c.ki_r = f(47);
    } else {
      c.ki_p = c.ki_r = 0;
    }
    // Firmware tanpa kolom 48 = robto_v3 asli: Kp/Kd roll tidak menggeser pinggul saat balance.
    c.roll_com = p.length >= 49 ? flag(48) : false;
    this.logLine("[SYNC OK] Semua parameter roll & pitch disalin dari ESP32 robot.", "info");
    this.bump();
  }

  /** Satu baris teks dari robot (USB atau log radio). */
  private processLine(raw: string, affectState: boolean) {
    const line = raw.trim();
    if (!line) return;
    if (line.startsWith("@TEL,")) {
      if (affectState) this.parseTel(line);
      return;
    }
    if (line.startsWith("@CFG,")) {
      if (affectState) this.parseCfg(line);
      return;
    }
    if (affectState) {
      const st = this.st;
      const mWait = line.match(/Konstan:\s*([\d.]+)\s*\/\s*([\d.]+)\s*dtk/);
      if (mWait) {
        const cur = parseFloat(mWait[1]) || 0;
        const tot = Math.max(0.1, parseFloat(mWait[2]) || 1);
        st.imuWaitProgress = clamp(cur / tot, 0, 1);
        st.imuWaitText = `IMU robot: ${cur.toFixed(2)} / ${tot.toFixed(2)} s`;
      } else if (line.includes("[IMU KONSTAN]")) {
        st.imuWaitProgress = 1;
        st.imuWaitText = "IMU robot konstan, lanjut";
      } else if (line.includes("[WALK_RL]")) st.modeLabel = "IRL: WALK_RL";
      else if (line.includes("MODE BALANCE AKTIF")) st.modeLabel = "IRL: BALANCE";
      else if (line.includes("MODE BALANCE_CP AKTIF")) st.modeLabel = "IRL: BALANCE_CP";
      else if (line.includes("[TIER 3")) st.modeLabel = "IRL: TIER 3 RECOVERY!";
      else if (line.includes("kembali mulus ke Homing")) {
        st.modeLabel = "IRL: HOME / IDLE";
        st.imuWaitProgress = 0;
      }
    }
    this.logLine(line, "rx");
  }

  // ----------------------------------------------------------------- USB
  async connectUsb(): Promise<boolean> {
    const api = serialApi();
    if (!api) {
      this.logLine(
        "[USB] Browser ini tidak mendukung Web Serial. Pakai Chrome / Edge di komputer (halaman https atau localhost).",
        "warn",
      );
      return false;
    }
    if (this.usbOpen || this.usbBusy) return this.usbOpen;
    this.usbBusy = true;
    this.bump();
    try {
      const port = await api.requestPort();
      await port.open({ baudRate: 115200 });
      if (!port.writable || !port.readable) throw new Error("port tidak bisa dibaca/ditulis");
      this.port = port;
      this.writer = port.writable.getWriter();
      this.setSource("usb");
      this.usbOpen = true;
      this.st.modeLabel = "LIVE USB TERHUBUNG";
      this.logLine("[USB] Port 115200 baud terbuka. Mengaktifkan telemetri @TEL 25 Hz…", "info");
      if (this.robotId) setUsbLink(this.robotId, true);
      // ESP32 bisa auto-reset saat port dibuka: kirim tel_on dua kali
      setTimeout(() => this.usbOpen && void this.send("tel_on", false), 250);
      setTimeout(() => this.usbOpen && void this.send("tel_on", false), 1600);

      const decoder = new TextDecoderStream();
      const closed = port.readable.pipeTo(decoder.writable as unknown as WritableStream<Uint8Array>);
      closed.catch(() => {});
      this.reader = decoder.readable.getReader();
      void this.readLoop();
      return true;
    } catch (err) {
      const msg = (err as Error).message || String(err);
      if (!/No port selected|cancel/i.test(msg)) {
        this.logLine(`[USB] Gagal membuka port: ${msg}. Tutup Serial Monitor Arduino IDE lebih dulu.`, "warn");
      }
      return false;
    } finally {
      this.usbBusy = false;
      this.bump();
    }
  }

  private async readLoop() {
    let buf = "";
    try {
      while (this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (!value) continue;
        buf += value;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const one = buf.slice(0, i);
          buf = buf.slice(i + 1);
          this.processLine(one, true);
        }
        if (buf.length > 4096) buf = buf.slice(-1024);
      }
    } catch (err) {
      this.logLine(`[USB] Pembacaan berhenti: ${(err as Error).message}`, "warn");
    } finally {
      await this.disconnectUsb(true);
    }
  }

  async disconnectUsb(alreadyClosed = false) {
    if (!this.usbOpen && !this.port) return;
    this.usbOpen = false;
    try {
      if (!alreadyClosed && this.writer) await this.writer.write(new TextEncoder().encode("tel_off\n"));
    } catch {
      /* port sudah lepas */
    }
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
      }
    } catch {
      /* abaikan */
    }
    try {
      this.writer?.releaseLock();
    } catch {
      /* abaikan */
    }
    try {
      await this.port?.close();
    } catch {
      /* abaikan */
    }
    this.reader = null;
    this.writer = null;
    this.port = null;
    if (this.robotId) setUsbLink(this.robotId, false);
    this.logLine("[USB] Port dilepas. Arduino IDE bisa dipakai upload lagi.", "info");
    if (this.source === "usb") {
      this.source = "sim";
      this.st.modeLabel = "SIMULASI (HOME)";
    }
    this.bump();
  }

  // ===================================================== engine lokal (sim)
  private async localMoveSmooth(target: Pose, durMs: number, tok: number, swingLeg: "L" | "R" | null = null, liftPeakZ = 0) {
    const start = clonePose(this.st.pose);
    const t0 = now();
    const d = Math.max(80, durMs);
    while (tok === this.tok) {
      const raw = clamp((now() - t0) / d, 0, 1);
      const s = quintic(raw);
      const p = lerpPose(start, target, s);
      if (swingLeg && liftPeakZ > 0) {
        const bell = Math.sin(Math.PI * s);
        const ft = swingLeg === "L" ? p.footL : p.footR;
        const f0 = swingLeg === "L" ? start.footL : start.footR;
        const f1 = swingLeg === "L" ? target.footL : target.footR;
        ft.z = lerp(f0.z, f1.z, s) + liftPeakZ * bell * bell;
        ft.pitchDeg = this.cfg.toe * bell;
      }
      this.st.pose = p;
      this.st.ch = solveWholeBodyIKToAngles(this.cfg, this.ref, p, false);
      if (raw >= 1) break;
      await sleep(16);
    }
  }

  private async localWaitImuGate(label: string, tok: number) {
    const cfg = this.cfg, st = this.st;
    if (!cfg.imu_wait) return;
    const hold = cfg.imu_hold;
    let stableStart = now();
    let anchorP = st.simDisturbPitch, anchorR = st.simDisturbRoll;
    this.logLine(`>> [SIM IMU WAIT] ${label} selesai → menunggu IMU konstan ${(hold / 1000).toFixed(2)} s…`, "sim");
    while (tok === this.tok) {
      const t = now();
      if (Math.abs(st.simDisturbPitch - anchorP) > cfg.imu_tol || Math.abs(st.simDisturbRoll - anchorR) > cfg.imu_tol) {
        anchorP = st.simDisturbPitch;
        anchorR = st.simDisturbRoll;
        stableStart = t;
      }
      const el = t - stableStart;
      st.imuWaitProgress = clamp(el / hold, 0, 1);
      st.imuWaitText = `Tunggu IMU: ${(el / 1000).toFixed(2)} / ${(hold / 1000).toFixed(2)} s`;
      if (el >= hold) {
        st.imuWaitProgress = 1;
        st.imuWaitText = `IMU konstan ${(hold / 1000).toFixed(1)} s, OK`;
        this.logLine(`>> [SIM IMU KONSTAN] Stabil ${(hold / 1000).toFixed(2)} s, lanjut siklus.`, "sim");
        break;
      }
      await sleep(25);
    }
  }

  private async localRunHalfStep(rightLeg: boolean, phaseOnly: number, tok: number) {
    const cfg = this.cfg, st = this.st;
    const s = rightLeg ? 1 : -1;
    const tag = rightLeg ? "R" : "L";
    const dShift = phaseOnly ? cfg.speed : cfg.wspeed;

    if (!phaseOnly || phaseOnly === 1) {
      st.modeLabel = `${tag}1: Shift CoM`;
      const p1 = clonePose(st.pose);
      p1.pelvisY = s * cfg.shifty;
      p1.pelvisZ = -cfg.wcrouch;
      p1.bodyRollDeg = -s * cfg.tilt;
      p1.supportLoad = s * 1.0;
      await this.localMoveSmooth(p1, dShift, tok);
      if (phaseOnly === 1 || tok !== this.tok) return;
    }
    if (!phaseOnly || phaseOnly === 2) {
      st.modeLabel = `${tag}2: Lift tegak`;
      const p2 = clonePose(st.pose);
      p2.pelvisY = s * cfg.shifty;
      p2.pelvisZ = -(cfg.wcrouch - cfg.pushz);
      p2.bodyRollDeg = -s * cfg.tilt;
      p2.supportLoad = s * 1.0;
      if (rightLeg) {
        p2.footR.z = cfg.liftz * 0.78;
        p2.footR.pitchDeg = cfg.toe;
      } else {
        p2.footL.z = cfg.liftz * 0.78;
        p2.footL.pitchDeg = cfg.toe;
      }
      await this.localMoveSmooth(p2, dShift * 0.75, tok);
      if (phaseOnly === 2 || tok !== this.tok) return;
    }
    if (!phaseOnly || phaseOnly === 3) {
      st.modeLabel = `${tag}3: Swing maju`;
      const p3 = clonePose(st.pose);
      p3.pelvisX = cfg.stepx * 0.35;
      p3.pelvisY = s * cfg.shifty;
      p3.pelvisZ = -(cfg.wcrouch - cfg.pushz);
      p3.bodyRollDeg = -s * cfg.tilt;
      p3.supportLoad = s * 1.0;
      if (rightLeg) {
        p3.footR.x = cfg.stepx;
        p3.footR.z = cfg.liftz;
        p3.footR.pitchDeg = cfg.toe;
        p3.footL.x = -cfg.stepx * 0.25;
        p3.armLDeg = clamp(180 - 16, 60, 180);
        p3.armRDeg = clamp(40 - 12, 10, 170);
      } else {
        p3.footL.x = cfg.stepx;
        p3.footL.z = cfg.liftz;
        p3.footL.pitchDeg = cfg.toe;
        p3.footR.x = -cfg.stepx * 0.25;
        p3.armLDeg = clamp(180, 60, 180);
        p3.armRDeg = clamp(40 + 18, 10, 170);
      }
      await this.localMoveSmooth(p3, dShift * 0.85, tok);
      if (phaseOnly === 3 || tok !== this.tok) return;
    }
    if (!phaseOnly || phaseOnly === 4) {
      st.modeLabel = `${tag}4: Touchdown`;
      const p4 = clonePose(st.pose);
      p4.pelvisZ = -cfg.lcrouch;
      if (rightLeg) {
        p4.footR.z = 0;
        p4.footR.pitchDeg = 0;
      } else {
        p4.footL.z = 0;
        p4.footL.pitchDeg = 0;
      }
      await this.localMoveSmooth(p4, dShift * 0.72, tok);
      if (phaseOnly === 4 || tok !== this.tok) return;
    }
    if (!phaseOnly || phaseOnly === 5) {
      st.modeLabel = `${tag}5: Center CoM`;
      const p5 = makeHomePose();
      p5.pelvisZ = -cfg.wcrouch * 0.5;
      await this.localMoveSmooth(p5, dShift * 0.85, tok);
    }
  }

  private async localMoveSwingArcWithBoost(target: Pose, useLeft: boolean, liftZ: number, toeDeg: number, durMs: number, hipBoostDeg: number, tok: number) {
    const cfg = this.cfg;
    const start = clonePose(this.st.pose);
    const t0 = now();
    const d = Math.max(90, durMs);
    while (tok === this.tok) {
      const raw = clamp((now() - t0) / d, 0, 1);
      const s = quintic(raw);
      const p = lerpPose(start, target, s);
      const bell = Math.sin(Math.PI * s);
      const ft = useLeft ? p.footL : p.footR;
      const f0 = useLeft ? start.footL : start.footR;
      const f1 = useLeft ? target.footL : target.footR;
      ft.z = lerp(f0.z, f1.z, s) + liftZ * bell * bell;
      ft.pitchDeg = lerp(f0.pitchDeg, f1.pitchDeg, s) + toeDeg * bell;
      this.st.pose = p;
      const chOut = solveWholeBodyIKToAngles(cfg, this.ref, p, false);
      if (hipBoostDeg > 0.05) {
        const boost = hipBoostDeg * bell;
        if (useLeft) chOut[7] = clamp(chOut[7] - cfg.hipDir * boost, SERVO_SAFE_MIN[7], SERVO_SAFE_MAX[7]);
        else chOut[8] = clamp(chOut[8] + cfg.hipDir * boost, SERVO_SAFE_MIN[8], SERVO_SAFE_MAX[8]);
      }
      this.st.ch = chOut;
      if (raw >= 1) break;
      await sleep(16);
    }
  }

  private markRecovered(stepX: number, stepY: number, useLeft: boolean, land: Pose) {
    this.balFilt = { pelX: land.pelvisX, pelY: land.pelvisY, pelZ: land.pelvisZ, bodyP: 0, bodyR: 0, outL: 0, outR: 0 };
    const r = this.rec;
    r.stepped = true;
    r.steppedLeft = useLeft;
    r.footX = stepX;
    r.footY = stepY;
    const imu = this.activeImu();
    r.anchorP = imu.p;
    r.anchorR = imu.r;
    r.stableSince = now();
  }

  private async localExecuteRecoveryStep(stepForwardMm: number, tok: number, autoReturn = false) {
    const cfg = this.cfg, st = this.st;
    const useLeft = this.rec.usedLeft;
    this.rec.usedLeft = !this.rec.usedLeft;
    st.modeLabel = `IDEAL TIER 3: ${stepForwardMm > 0 ? "MAJU" : "MUNDUR"} (${stepForwardMm.toFixed(0)} mm)`;
    this.logLine(
      `>> [SIM TIER 3] Dorongan IMU → kaki ${useLeft ? "KIRI" : "KANAN"} melangkah ${stepForwardMm > 0 ? "maju" : "mundur"} (${stepForwardMm.toFixed(1)} mm)`,
      "sim",
    );
    const shiftP = makeHomePose();
    shiftP.pelvisY = useLeft ? -(cfg.shifty * 0.85) : +(cfg.shifty * 0.85);
    shiftP.pelvisZ = -5.5;
    shiftP.bodyRollDeg = useLeft ? +(cfg.tilt * 0.75) : -(cfg.tilt * 0.75);
    shiftP.supportLoad = useLeft ? -1.0 : +1.0;
    if (useLeft) shiftP.footR.z = -cfg.pushz;
    else shiftP.footL.z = -cfg.pushz;
    await this.localMoveSmooth(shiftP, 160, tok);
    if (tok !== this.tok) return;

    const landP = clonePose(shiftP);
    if (useLeft) {
      landP.footL.x = stepForwardMm;
      landP.footL.z = 0;
      landP.footR.z = 0;
    } else {
      landP.footR.x = stepForwardMm;
      landP.footR.z = 0;
      landP.footL.z = 0;
    }
    landP.pelvisX = stepForwardMm * cfg.rec_follow;
    landP.pelvisY = 0;
    landP.pelvisZ = -cfg.rec_crouch;
    landP.bodyRollDeg = 0;
    landP.supportLoad = 0;
    landP.armLDeg = clamp(180 - (stepForwardMm > 0 ? 25 : 0), 60, 180);
    landP.armRDeg = clamp(40 + (stepForwardMm > 0 ? 25 : -20), 10, 150);
    await this.localMoveSwingArcWithBoost(landP, useLeft, cfg.rec_lift, stepForwardMm >= 0 ? 7.0 : -3.0, 290, cfg.rec_hip, tok);
    if (tok !== this.tok) return;

    this.markRecovered(stepForwardMm, 0, useLeft, landP);
    if (autoReturn) {
      await sleep(cfg.rec_hold);
      if (tok !== this.tok) return;
      await this.localReturnRecoveryToBalance(tok);
      st.modeLabel = "IDLE (HOME)";
    }
  }

  private async localExecuteLateralRollStep(stepYMm: number, tok: number, autoReturn = false) {
    const cfg = this.cfg, st = this.st;
    const useLeft = stepYMm > 0;
    const y = useLeft ? clamp(stepYMm, 8, 26) : clamp(stepYMm, -26, -8);
    st.modeLabel = `IDEAL TIER 3 ROLL: ${useLeft ? "KIRI" : "KANAN"} (${y.toFixed(0)} mm)`;
    this.logLine(`>> [SIM TIER 3 ROLL] Buka kuda-kuda ${useLeft ? "kiri" : "kanan"} (${y.toFixed(1)} mm)`, "sim");

    const shiftP = makeHomePose();
    shiftP.pelvisY = useLeft ? -(cfg.shifty * 0.82) : +(cfg.shifty * 0.82);
    shiftP.pelvisZ = -5.5;
    shiftP.bodyRollDeg = useLeft ? +(cfg.tilt * 0.75) : -(cfg.tilt * 0.75);
    shiftP.supportLoad = useLeft ? -1.0 : +1.0;
    if (useLeft) shiftP.footR.z = -cfg.pushz;
    else shiftP.footL.z = -cfg.pushz;
    await this.localMoveSmooth(shiftP, 145, tok);
    if (tok !== this.tok) return;

    const landP = clonePose(shiftP);
    if (useLeft) {
      landP.footL.y = y;
      landP.footL.z = 0;
      landP.footR.z = 0;
    } else {
      landP.footR.y = y;
      landP.footR.z = 0;
      landP.footL.z = 0;
    }
    landP.pelvisX = 0;
    landP.pelvisY = y * 0.48;
    landP.pelvisZ = -cfg.rec_crouch;
    landP.bodyRollDeg = 0;
    landP.supportLoad = 0;
    await this.localMoveSwingArcWithBoost(landP, useLeft, cfg.rec_lift * 0.88, 3.0, 260, cfg.rec_hip * 0.65, tok);
    if (tok !== this.tok) return;

    this.markRecovered(0, y, useLeft, landP);
    if (autoReturn) {
      await sleep(cfg.rec_hold);
      if (tok !== this.tok) return;
      await this.localReturnRecoveryToBalance(tok);
      st.modeLabel = "IDLE (HOME)";
    }
  }

  private async localReturnRecoveryToBalance(tok: number) {
    const cfg = this.cfg, st = this.st, r = this.rec;
    st.modeLabel = "IDEAL TIER 3: kembali sejajar";
    this.logLine(">> [SIM STABIL] IMU stabil, telapak kembali sejajar ke balance…", "sim");
    const unloadP = clonePose(st.pose);
    unloadP.pelvisX = 0;
    unloadP.pelvisY = r.steppedLeft ? -(cfg.shifty * 0.88) : +(cfg.shifty * 0.88);
    unloadP.pelvisZ = -cfg.wcrouch;
    unloadP.bodyRollDeg = r.steppedLeft ? +(cfg.tilt * 0.8) : -(cfg.tilt * 0.8);
    unloadP.supportLoad = r.steppedLeft ? -1.0 : +1.0;
    if (r.steppedLeft) unloadP.footR.z = -cfg.pushz;
    else unloadP.footL.z = -cfg.pushz;
    await this.localMoveSmooth(unloadP, 240, tok);
    if (tok !== this.tok) return;

    const backP = clonePose(unloadP);
    backP.footL = { x: 0, y: 0, z: 0, pitchDeg: 0, rollDeg: 0 };
    backP.footR = { x: 0, y: 0, z: 0, pitchDeg: 0, rollDeg: 0 };
    if (r.steppedLeft) backP.footR.z = -cfg.pushz;
    else backP.footL.z = -cfg.pushz;
    await this.localMoveSwingArcWithBoost(backP, r.steppedLeft, cfg.rec_lift * 0.8, 5.0, 300, cfg.rec_hip * 0.75, tok);
    if (tok !== this.tok) return;

    const balPose = makeHomePose();
    balPose.pelvisZ = -cfg.crouch;
    await this.localMoveSmooth(balPose, 240, tok);
    r.stepped = false;
    r.footX = 0;
    r.footY = 0;
    this.balFilt = { pelX: 0, pelY: 0, pelZ: -cfg.crouch, bodyP: 0, bodyR: 0, outL: 0, outR: 0 };
    this.balInt = { p: 0, r: 0 };
    st.imuWaitProgress = 0;
    st.imuWaitText = "Telapak sejajar (balance aktif)";
  }

  /** IMU yang dipakai simulasi ideal: IMU robot asli saat HIL + live, selain itu slider dorongan. */
  activeImu() {
    const st = this.st;
    if (this.live && st.hil) {
      return { p: st.imuPitch, r: st.imuRoll, y: st.imuYaw, wp: st.pitchRate, wr: st.rollRate, wy: st.yawRate, fromRealImu: true };
    }
    return { p: st.simDisturbPitch, r: st.simDisturbRoll, y: this.cfg.imuYawSign * st.simDisturbYaw, wp: 0, wr: 0, wy: 0, fromRealImu: false };
  }

  private async localTestSingleReflex(simP: number, simR: number, label: string, tok: number) {
    const st = this.st;
    st.modeLabel = `UJI REFLEKS: ${label}`;
    const prevP = st.simDisturbPitch, prevR = st.simDisturbRoll;
    st.simDisturbPitch = simP;
    st.simDisturbRoll = simR;
    this.bump();
    this.loopMode = "BALANCE";
    await sleep(2200);
    if (tok !== this.tok) return;
    this.loopMode = "IDLE";
    st.simDisturbPitch = prevP;
    st.simDisturbRoll = prevR;
    this.bump();
    await this.localMoveSmooth(makeHomePose(), 380, tok);
    st.modeLabel = "IDLE (HOME)";
  }

  private async handleLocal(cmdRaw: string) {
    const cmd = cmdRaw.trim().toLowerCase();
    const cfg = this.cfg, st = this.st;
    // perintah tuning / toggle sudah diterapkan di applyCfgFromLine: jangan hentikan gerakan
    if (/\s/.test(cmd) || ["inv_step", "inv_step_r", "inv_hiproll", "inv_hiproll_r", "inv_roll", "imu_wait", "autostep", "roll_com", "bl_on", "bl_off", "tel_cfg", "tel_on", "tel_off", "status", "help", "radio", "imu_scan"].includes(cmd)) {
      if (cmd.startsWith("inv_")) {
        this.logLine(`>> [SIM] Arah dibalik: stepPitchDir=${cfg.stepPitchDir}, stepRollDir=${cfg.stepRollDir}, hipRollDirL=${cfg.hipRollDirL}, hipRollDirR=${cfg.hipRollDirR}, rollDir=${cfg.rollDir}`, "sim");
      } else if (cmd === "imu_scan") {
        this.logLine(">> [SIM] Scan I2C membaca kabel BNO055 di robot asli. Pilih sumber Alat atau USB untuk mencoba.", "sim");
      } else if (cmd === "status" || cmd === "help" || cmd === "radio" || cmd === "tel_cfg") {
        this.logLine(`>> [SIM] "${cmd}" hanya dijawab robot asli. Pilih sumber Alat atau USB.`, "sim");
      }
      return;
    }
    const tok = ++this.tok;
    this.loopMode = "IDLE";
    this.rec.stepped = false;
    st.imuWaitProgress = 0;

    if (cmd === "home" || cmd === "stop") {
      st.modeLabel = "HOMING…";
      await this.localMoveSmooth(makeHomePose(), 420, tok);
      if (tok === this.tok) {
        st.modeLabel = "IDLE (HOME)";
        st.imuWaitText = "Gerbang IMU: siap";
      }
      return;
    }
    if (cmd === "yaw_zero" || cmd === "imu_zero") {
      this.logLine(`>> [SIM] Tare nol ${cmd === "imu_zero" ? "roll/pitch/yaw" : "yaw"} (heading = 0,0°).`, "sim");
      return;
    }
    if (cmd === "inv_imu_y") {
      this.logLine(`>> [SIM] Arah IMU yaw dibalik: imuYawSign = ${cfg.imuYawSign}`, "sim");
      return;
    }
    if (cmd === "yaw_head") {
      this.logLine(`>> [SIM] Kepala Ch13 melawan yaw: ${st.yawHeadTrack ? "ON" : "OFF"}`, "sim");
      return;
    }
    if (cmd === "imu_imuplus" || cmd === "imu_ndof") {
      this.logLine(`>> [SIM] Mode fusi BNO055: ${cmd === "imu_ndof" ? "NDOF (9-DOF, kompas)" : "IMUPLUS (6-DOF, tanpa magnet)"}`, "sim");
      return;
    }
    if (/^r[1-5]$/.test(cmd)) return this.localRunHalfStep(true, parseInt(cmd[1], 10), tok);
    if (/^l[1-5]$/.test(cmd)) return this.localRunHalfStep(false, parseInt(cmd[1], 10), tok);
    if (cmd === "r12345" || cmd === "l12345") {
      await this.localRunHalfStep(cmd[0] === "r", 0, tok);
      await this.localWaitImuGate(cmd[0] === "r" ? "R1..R5" : "L1..L5", tok);
      if (tok === this.tok) st.modeLabel = "IDLE (HOME)";
      return;
    }
    if (cmd === "rl" || cmd === "step") {
      await this.localRunHalfStep(true, 0, tok);
      if (tok !== this.tok) return;
      await this.localWaitImuGate("Siklus R1..R5", tok);
      if (tok !== this.tok) return;
      await this.localRunHalfStep(false, 0, tok);
      if (tok !== this.tok) return;
      await this.localWaitImuGate("Siklus L1..L5", tok);
      if (tok === this.tok) st.modeLabel = "IDLE (HOME)";
      return;
    }
    if (cmd === "walk_rl" || cmd === "walk" || cmd === "march") {
      this.loopMode = cmd.toUpperCase();
      const savedStepX = cfg.stepx;
      while (tok === this.tok) {
        if (cmd === "march") cfg.stepx = 0;
        await this.localRunHalfStep(true, 0, tok);
        if (cmd === "march") cfg.stepx = savedStepX;
        if (tok !== this.tok) break;
        await this.localWaitImuGate("Siklus kanan", tok);
        if (tok !== this.tok) break;
        if (cmd === "march") cfg.stepx = 0;
        await this.localRunHalfStep(false, 0, tok);
        if (cmd === "march") cfg.stepx = savedStepX;
        if (tok !== this.tok) break;
        await this.localWaitImuGate("Siklus kiri", tok);
      }
      return;
    }
    if (cmd === "test_hout") {
      st.modeLabel = "UJI BUKA KELUAR Ch9 & Ch10 (/\\)";
      const wideP = makeHomePose();
      wideP.pelvisZ = -7.0;
      wideP.footL.y = +24.0;
      wideP.footR.y = -24.0;
      await this.localMoveSmooth(wideP, 360, tok);
      if (tok !== this.tok) return;
      st.ch[9] = clamp(st.ch[9] + cfg.hipRollDirL * cfg.rollDir * +6.0, SERVO_SAFE_MIN[9], SERVO_SAFE_MAX[9]);
      st.ch[10] = clamp(st.ch[10] + cfg.hipRollDirR * cfg.rollDir * -6.0, SERVO_SAFE_MIN[10], SERVO_SAFE_MAX[10]);
      await sleep(2000);
      if (tok !== this.tok) return;
      await this.localMoveSmooth(makeHomePose(), 360, tok);
      st.modeLabel = "IDLE (HOME)";
      return;
    }
    if (cmd === "test_bal_l") return this.localTestSingleReflex(0, -12, "KIRI (−12° roll)", tok);
    if (cmd === "test_bal_r") return this.localTestSingleReflex(0, +12, "KANAN (+12° roll)", tok);
    if (cmd === "test_rec_f") return this.localExecuteRecoveryStep(+cfg.rec_step, tok, true);
    if (cmd === "test_rec_b") return this.localExecuteRecoveryStep(-cfg.rec_step, tok, true);
    if (cmd === "test_rec_l") return this.localExecuteLateralRollStep(+cfg.rec_step_y, tok, true);
    if (cmd === "test_rec_r") return this.localExecuteLateralRollStep(-cfg.rec_step_y, tok, true);
    if (cmd === "balance" || cmd === "balance_cp") {
      this.loopMode = cmd.toUpperCase();
      this.balFilt = { pelX: 0, pelY: 0, pelZ: -cfg.crouch, bodyP: 0, bodyR: 0, outL: 0, outR: 0 };
      this.balInt = { p: 0, r: 0 };
      st.modeLabel = `AKTIF: ${this.loopMode}`;
      this.logLine(`>> [SIM] ${this.loopMode} aktif (zona diam roll ${cfg.roll_db.toFixed(1)}°). Geser slider dorongan untuk melihat reaksinya.`, "sim");
      return;
    }
    this.logLine(`>> [SIM] Perintah "${cmd}" tidak disimulasikan (tetap dikenal robot asli).`, "sim");
  }

  /** Loop 50 Hz: IMU -> simulasi ideal (fokus roll + pitch, identik robto_v3). */
  private balanceTick() {
    const cfg = this.cfg, st = this.st, rec = this.rec, bf = this.balFilt;
    const hilActive = st.hil;
    const offlineBal = !this.live && this.source === "sim" && (this.loopMode === "BALANCE" || this.loopMode === "BALANCE_CP");
    if (!hilActive && !offlineBal) return;
    if (this.tier3Busy) return;

    const imu = this.activeImu();
    const pImu = imu.p, rImu = imu.r, wpImu = imu.wp, wrImu = imu.wr;
    const effPitch = pImu + 0.12 * wpImu;
    const effRoll = rImu + 0.14 * wrImu;
    const stepPitch = imu.fromRealImu ? cfg.stepPitchDir * effPitch : effPitch;
    const stepRoll = cfg.stepRollDir * effRoll;

    const runTier3 = (job: (tok: number) => Promise<void>, after?: (saved: string) => void) => {
      this.tier3Busy = true;
      const tok = ++this.tok;
      const saved = this.loopMode;
      void job(tok).then(() => {
        this.loopMode = saved;
        after?.(saved);
        this.tier3Busy = false;
      });
    };

    // 1A. Tier 3 roll samping
    if (cfg.autostep && !rec.stepped && Math.abs(stepRoll) > cfg.rec_trig_r && Math.abs(stepRoll) >= Math.abs(stepPitch) * 0.85) {
      const stepY = stepRoll > 0 ? -cfg.rec_step_y : +cfg.rec_step_y;
      runTier3((tok) => this.localExecuteLateralRollStep(stepY, tok, false));
      return;
    }
    // 1B. Tier 3 pitch maju / mundur
    if (cfg.autostep && !rec.stepped && Math.abs(stepPitch) > cfg.rec_trig) {
      const stepLen = stepPitch > 0 ? +cfg.rec_step : -cfg.rec_step;
      runTier3((tok) => this.localExecuteRecoveryStep(stepLen, tok, false));
      return;
    }
    // 2. Pantau kestabilan setelah Tier 3
    if (rec.stepped) {
      const t = now();
      const stableNow =
        Math.abs(pImu - rec.anchorP) <= cfg.rec_tol &&
        Math.abs(rImu - rec.anchorR) <= cfg.rec_tol &&
        Math.abs(wpImu) <= 8.0 && Math.abs(wrImu) <= 8.0 &&
        Math.abs(stepPitch) < cfg.rec_trig * 0.9 &&
        Math.abs(stepRoll) < cfg.rec_trig_r * 0.9;
      if (!stableNow) {
        rec.anchorP = pImu;
        rec.anchorR = rImu;
        rec.stableSince = t;
      }
      const held = t - rec.stableSince;
      st.imuWaitProgress = clamp(held / cfg.rec_hold, 0, 1);
      st.imuWaitText = `Tier 3 tunggu stabil: ${(held / 1000).toFixed(2)} / ${(cfg.rec_hold / 1000).toFixed(2)} s`;
      if (held >= cfg.rec_hold) {
        runTier3(
          (tok) => this.localReturnRecoveryToBalance(tok),
          (saved) => {
            st.modeLabel = hilActive ? "HIL: IMU FISIK → IDEAL" : `AKTIF: ${saved}`;
          },
        );
        return;
      }
    } else if (hilActive) {
      st.modeLabel = "HIL: IMU FISIK → IDEAL";
    }

    // 3. Stabilisasi multi-lapis
    const isCp = !hilActive && this.loopMode === "BALANCE_CP";
    const dbP = isCp ? cfg.cp_db : cfg.deadband;
    const dbR = isCp ? Math.min(cfg.cp_db, cfg.roll_db) : cfg.roll_db;
    const pFwd = imu.fromRealImu ? cfg.stepPitchDir * pImu : pImu;
    const wpFwd = imu.fromRealImu ? cfg.stepPitchDir * wpImu : wpImu;
    const ep = deadband(pFwd, dbP);
    const er = deadband(rImu, dbR);
    const rateP = deadband(wpFwd, 14.0);
    const rateR = deadband(wrImu, 5.0);

    const pose = clonePose(st.pose);
    let boostL = 0, boostR = 0;
    if (!isCp) {
      const baseX = rec.stepped ? rec.footX * cfg.rec_follow : 0;
      const baseY = rec.stepped ? rec.footY * 0.48 : 0;
      const absR = Math.abs(er), absRateR = Math.abs(rateR);
      const snap = absR > 0.05 ? Math.tanh(absR / 1.2) : 0;
      const symOut = cfg.r_preload * 3.8 * snap + cfg.kp_hout * 0.75 * absR + 0.07 * absRateR;
      const domOut = cfg.kp_hout * 0.85 * absR + 0.09 * absRateR;
      const desOutL = er < 0 ? clamp(symOut + domOut, 0, 32) : clamp(symOut, 0, 26);
      const desOutR = er >= 0 ? clamp(symOut + domOut, 0, 32) : clamp(symOut, 0, 26);
      const preAnkR = cfg.r_preload * (er >= 0 ? snap : -snap);

      // Suku I: sama persis dengan firmware (dt 20 ms, anti-windup 8 mm / 4 mm, tahan saat Tier 3).
      const bi = this.balInt;
      const dt = 0.02;
      if (cfg.ki_p > 0.001) {
        if (!rec.stepped) bi.p += ep * dt;
        const lim = Math.min(40, 8 / cfg.ki_p);
        bi.p = clamp(bi.p, -lim, lim);
      } else bi.p = 0;
      if (cfg.ki_r > 0.001) {
        if (!rec.stepped) bi.r += er * dt;
        const lim = Math.min(40, 4 / cfg.ki_r);
        bi.r = clamp(bi.r, -lim, lim);
      } else bi.r = 0;
      const iPelX = -cfg.ki_p * bi.p;
      const iPelY = cfg.ki_r * bi.r;
      const rollCom = !!cfg.roll_com;

      const desPelX = baseX + clamp(-cfg.kp_p * ep - cfg.kd * rateP + iPelX, -20, 20);
      // roll_com ON: Kp/Ki/Kd roll menggeser pinggul relatif telapak. OFF: saling hapus seperti robto_v3.
      const desPelY = baseY + clamp(0.35 * cfg.kp_r * er + 0.3 * cfg.kd_r * rateR + (rollCom ? iPelY : 0), -8, 8);
      const desBodyP = clamp(-0.2 * ep - 0.04 * rateP, -6, 6);
      const desBodyR = clamp(-0.12 * cfg.body_r * er, -3, 3);
      const tiltMag = Math.hypot(ep, er * 1.3);
      let desPelZ = -(rec.stepped ? cfg.rec_crouch : cfg.crouch);
      if (tiltMag > 1.2) desPelZ -= clamp((tiltMag - 1.2) * 0.8, 0, 12.5);

      bf.outL += clamp(0.72 * (desOutL - bf.outL), -7.5, 7.5);
      bf.outR += clamp(0.72 * (desOutR - bf.outR), -7.5, 7.5);
      bf.pelX += clamp(0.5 * (desPelX - bf.pelX), -4.0, 4.0);
      bf.pelY += clamp(0.72 * (desPelY - bf.pelY), -5.0, 5.0);
      bf.pelZ += clamp(0.72 * (desPelZ - bf.pelZ), -3.2, 3.2);
      bf.bodyP += clamp(0.5 * (desBodyP - bf.bodyP), -1.8, 1.8);
      bf.bodyR += clamp(0.72 * (desBodyR - bf.bodyR), -2.0, 2.0);

      pose.pelvisX = bf.pelX;
      pose.pelvisY = bf.pelY;
      pose.pelvisZ = bf.pelZ;
      pose.bodyPitchDeg = bf.bodyP;
      pose.bodyRollDeg = bf.bodyR;

      const diffZ = clamp(cfg.diff_z * er + 0.04 * rateR, -11.5, 11.5);
      if (!rec.stepped) {
        pose.footL.x = 0;
        pose.footR.x = 0;
        if (rollCom) {
          // Telapak tetap (hanya buka keluar), pinggul bergeser bf.pelY -> CoM pindah.
          pose.footL.y = +bf.outL;
          pose.footR.y = -bf.outR;
        } else {
          // robto_v3 asli: telapak ikut pinggul; suku I roll tetap lewat telapak.
          pose.footL.y = pose.pelvisY + bf.outL - iPelY;
          pose.footR.y = pose.pelvisY - bf.outR - iPelY;
        }
      }
      pose.footL.z = diffZ;
      pose.footR.z = -diffZ;
      pose.footL.pitchDeg = pose.footR.pitchDeg = clamp(-0.12 * ep, -9, 9);
      const desFootRoll = clamp(cfg.kp_ar * er + 0.06 * rateR + preAnkR, -16, 16);
      pose.footL.rollDeg = desFootRoll;
      pose.footR.rollDeg = desFootRoll;

      const armPitch = clamp(ep * 1.8, -28, 28);
      const armRoll = clamp(er * 1.6, -22, 22);
      pose.armLDeg = clamp(180 - Math.abs(armPitch) - Math.max(0, armRoll), 75, 180);
      pose.armRDeg = clamp(40 + armPitch + Math.max(0, -armRoll), 5, 145);
      pose.headDeg = st.yawHeadTrack ? clamp(90.0 - (imu.y || 0), 20, 160) : 90.0;
      pose.supportLoad = 0;
      boostL = clamp(bf.outL * 0.22, 0, 9.0);
      boostR = clamp(bf.outR * 0.22, 0, 9.0);
    } else {
      pose.pelvisX = 0;
      pose.pelvisY = 0;
      pose.pelvisZ = 0;
      pose.footL.pitchDeg = pose.footR.pitchDeg = clamp(-0.75 * ep, -14, 14);
      pose.footL.rollDeg = pose.footR.rollDeg = clamp(0.75 * er, -14, 14);
      pose.headDeg = st.yawHeadTrack ? clamp(90.0 - (imu.y || 0), 20, 160) : 90.0;
    }
    st.pose = pose;
    const ch = solveWholeBodyIKToAngles(cfg, this.ref, pose, true);
    if (boostL > 0 || boostR > 0) {
      ch[9] = clamp(ch[9] + cfg.hipRollDirL * cfg.rollDir * +boostL, SERVO_SAFE_MIN[9], SERVO_SAFE_MAX[9]);
      ch[10] = clamp(ch[10] + cfg.hipRollDirR * cfg.rollDir * -boostR, SERVO_SAFE_MIN[10], SERVO_SAFE_MAX[10]);
    }
    st.ch = ch;
  }
}

/** Satu-satunya engine humanoid di browser. */
export const hm = new HmEngine();
