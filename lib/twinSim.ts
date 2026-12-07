// Simulasi digital twin tiap trainer kit (dipakai saat kit tidak tersambung,
// atau saat pengguna memilih mode Simulasi). Hukum kendali meniru firmware
// slave (Firmware Slave Fix/), parameter fisik sebagian masih PERKIRAAN:
// lihat PENGUKURAN_DIGITAL_TWIN.md. Begitu data ukur alat ada, cukup ganti
// angka di PARAM.
//
// Keluaran simulasi memakai arti dan satuan yang SAMA dengan telemetri alat
// (actual / output / roll / pitch), jadi gambar twin dan panel sensor tidak
// perlu tahu apakah datanya dari alat atau dari simulasi.

import { GAIT_CODES, type HumMode } from "@/lib/humanoid";
import { beamFromMotor } from "./bbLinkage";

export type TwinFamily = "ball_beam" | "bi_rotor" | "lin_pend" | "rot_pend" | "humanoid";

export interface TwinPid {
  kp: number;
  ki: number;
  kd: number;
}

/** Sama dengan isi paket 17 byte slave. */
export interface TwinSample {
  actual: number;
  output: number;
  roll: number;
  pitch: number;
  /** Mode kendali saat ini, untuk keterangan di layar. */
  mode: string;
}

export interface TwinInput {
  running: boolean;
  setpoint: number;
  pid: TwinPid;
  gait?: HumMode;
}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap180 = (d: number) => {
  let a = ((d + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
};

/** Parameter fisik. [ukur] = dari kode/alat, [kira] = perkiraan sementara. */
export const PARAM = {
  ball_beam: {
    halfBeamCm: 13.5, // [ukur] bilah 27 cm
    rollFactor: 5 / 7, // [kira] bola pejal di permukaan datar
    angleMin: -6, // [ukur] sudut MOTOR, penahan bawah (bilah ~-1,4°)
    angleMax: 20, // [ukur] sudut motor (bilah ~4°, lewat engkol)
    rateDps: 48, // [ukur] pembatas laju sudut firmware
  },
  bi_rotor: {
    accPerPct: 20, // [kira] deg/s^2 per % selisih thrust
    damp: 0.8, // [kira] 1/s redaman udara + poros
    motorTau: 0.06, // [kira] s, respons ESC + motor
    restDeg: -40, // [kira] batang bersandar di penahan
    limitDeg: 45, // [ukur] fault sudut firmware
  },
  lin_pend: {
    lEq: 0.184, // [kira] m, panjang ekuivalen dari SWING_W0 7,3 rad/s
    accPerPwm: 0.1, // [kira] m/s^2 per satuan PWM (255 = penuh)
    cartDamp: 30, // [kira] 1/s, back-EMF motor DC (kereta ~0,85 m/s di PWM penuh)
    halfRailMm: 220, // [ukur] travel homing ~440 mm
    enterDeg: 18, // [ukur] ENTER_ANGLE
    exitDeg: 25, // [ukur] EXIT_ANGLE
    kpos: 0.6, // [ukur] PWM/mm
    kposD: 0.6, // [ukur] PWM/(mm/s)
    swingGain: 2.5, // [ukur] SWING_GAIN
  },
  rot_pend: {
    lenM: 0.165, // [ukur di kode, belum ditimbang] batang seragam
    armM: 0.1, // [ukur di kode]
    accFull: 7500, // [ukur] deg/s^2 lengan saat keluaran 100 %
    kpArm: 0.066, // [ukur] deg setpoint per deg lengan
    kdArm: 0.035, // [ukur]
    armLimit: 120, // [ukur] batas kabel
    enterDeg: 20, // [ukur] CATCH_ENTER_DEG
    exitDeg: 35, // [ukur] CATCH_EXIT_DEG
    swingAcc: 3500, // [ukur] SWING_ACC_DEF
  },
};

export interface TwinSim {
  step(dt: number, inp: TwinInput): void;
  sample(): TwinSample;
  /** Gangguan kecil: dorongan / ketukan. */
  kick(): void;
  reset(): void;
}

// ---------------------------------------------------------------------------
//  Ball & Beam: PID dua arah persis rumus firmware (zona ujung tidak dipakai)
//  sudut = -(Kp*e + Ki*int(e) - Kd*v), e = setpoint - posisi
// ---------------------------------------------------------------------------
class BallBeamSim implements TwinSim {
  x = 8; v = 0; ang = -6; integ = 0;
  reset() { this.x = 8; this.v = 0; this.ang = -6; this.integ = 0; }
  kick() { this.v += 12; }
  step(dt: number, inp: TwinInput) {
    const P = PARAM.ball_beam;
    let target = P.angleMin;
    if (inp.running) {
      const e = inp.setpoint - this.x;
      this.integ = clamp(this.integ + e * dt, -5 / Math.max(inp.pid.ki, 1e-3), 5 / Math.max(inp.pid.ki, 1e-3));
      target = -(inp.pid.kp * e + inp.pid.ki * this.integ - inp.pid.kd * this.v);
    } else {
      this.integ = 0;
    }
    target = clamp(target, P.angleMin, P.angleMax);
    const maxStep = P.rateDps * dt;
    this.ang += clamp(target - this.ang, -maxStep, maxStep);
    // sudut motor -> sudut bilah lewat engkol; bilah positif membuat bola
    // menggelinding ke arah sensor (posisi negatif)
    const a = -P.rollFactor * 981 * Math.sin(beamFromMotor(this.ang) * D2R) - 0.3 * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    if (this.x > P.halfBeamCm) { this.x = P.halfBeamCm; this.v = Math.min(0, -0.2 * this.v); }
    if (this.x < -P.halfBeamCm) { this.x = -P.halfBeamCm; this.v = Math.max(0, -0.2 * this.v); }
  }
  sample(): TwinSample {
    return { actual: this.x, output: this.ang, roll: 0, pitch: 0, mode: "" };
  }
}

// ---------------------------------------------------------------------------
//  Bi-rotor: u[%] = Kp*e + Ki*int(e) - Kd*laju, thrust diferensial
// ---------------------------------------------------------------------------
class BiRotorSim implements TwinSim {
  th = PARAM.bi_rotor.restDeg; w = 0; u = 0; uAct = 0; integ = 0; spRamp = 0; fault = false;
  reset() { this.th = PARAM.bi_rotor.restDeg; this.w = 0; this.u = 0; this.uAct = 0; this.integ = 0; this.fault = false; }
  kick() { this.w += 40; }
  step(dt: number, inp: TwinInput) {
    const P = PARAM.bi_rotor;
    if (!inp.running) this.fault = false;
    const on = inp.running && !this.fault;
    if (on) {
      // setpoint bergerak <= 20 deg/s, seperti firmware
      this.spRamp += clamp(inp.setpoint - this.spRamp, -20 * dt, 20 * dt);
      const e = this.spRamp - this.th;
      this.integ = clamp(this.integ + e * dt, -30 / Math.max(inp.pid.ki, 1e-3), 30 / Math.max(inp.pid.ki, 1e-3));
      this.u = clamp(inp.pid.kp * e + inp.pid.ki * this.integ - inp.pid.kd * this.w, -100, 100);
    } else {
      this.u = 0;
      this.integ = 0;
      this.spRamp = this.th;
    }
    this.uAct += ((this.u - this.uAct) * dt) / P.motorTau;
    const acc = on ? P.accPerPct * this.uAct - P.damp * this.w : -30 - P.damp * this.w;
    this.w += acc * dt;
    this.th += this.w * dt;
    if (this.th < P.restDeg) { this.th = P.restDeg; this.w = Math.max(0, this.w); }
    if (this.th > -P.restDeg) { this.th = -P.restDeg; this.w = Math.min(0, this.w); }
    if (on && Math.abs(this.th) > P.limitDeg) this.fault = true;
  }
  sample(): TwinSample {
    return {
      actual: this.th,
      output: this.u,
      roll: this.th,
      pitch: 0,
      mode: this.fault ? "FAULT sudut > 45°" : "",
    };
  }
}

// ---------------------------------------------------------------------------
//  Linear inverted pendulum: swing-up energi + balancing full-state firmware
//  u = Kp*th + Ki*int(th) + Kd*dth + (KPOS*x + KPOS_D*dx)   [PWM, 255 = penuh]
// ---------------------------------------------------------------------------
class LinPendSim implements TwinSim {
  th = 180; w = 0; x = 0; v = 0; integ = 0; balancing = false; pwm = 0;
  reset() { this.th = 180; this.w = 0; this.x = 0; this.v = 0; this.integ = 0; this.balancing = false; this.pwm = 0; }
  kick() { this.w += 40; }
  step(dt: number, inp: TwinInput) {
    const P = PARAM.lin_pend;
    const g = 9.81;
    const w0 = Math.sqrt(g / P.lEq);
    const thW = wrap180(this.th); // 0 = tegak
    let pwm = 0;
    if (inp.running) {
      if (this.balancing) {
        if (Math.abs(thW) > P.exitDeg || Math.abs(this.x) > P.halfRailMm * 0.85) {
          this.balancing = false;
          this.integ = 0;
        }
      } else if (Math.abs(thW) < P.enterDeg && Math.abs(this.w) < 150) {
        this.balancing = true;
      }
      if (this.balancing) {
        this.integ = clamp(this.integ + thW * dt, -50, 50);
        pwm = inp.pid.kp * thW + inp.pid.ki * this.integ + inp.pid.kd * this.w + P.kpos * this.x + P.kposD * this.v;
      } else {
        // pompa energi: E = 0 saat diam tegak, -2 saat diam menggantung
        const thR = thW * D2R;
        const E = 0.5 * Math.pow((this.w * D2R) / w0, 2) + Math.cos(thR) - 1;
        // Kereta bermotor DC praktis dikendalikan KECEPATAN (back-EMF besar),
        // jadi PWM dibuat sebanding simpangan dari bawah (phi): kecepatan
        // kereta ~ phi berarti percepatannya searah laju ayunan -> energi naik.
        // Kecil di bawah (phi = 0) untuk menendang dari diam.
        const phi = wrap180(thW - 180) || 2;
        pwm = clamp(-P.swingGain * 2 * (E - 0.05) * phi, -245, 245);
        // jaga kereta di tengah rel
        pwm -= 0.3 * this.x + 0.03 * this.v;
        if (Math.abs(this.x) > P.halfRailMm * 0.7 && Math.sign(pwm) === Math.sign(this.x)) pwm = 0;
      }
    } else {
      this.balancing = false;
      this.integ = 0;
    }
    this.pwm = clamp(pwm, -255, 255);
    // kereta: motor DC menghasilkan percepatan, gesekan sebanding kecepatan
    const accMm = (P.accPerPwm * this.pwm - P.cartDamp * (this.v / 1000)) * 1000;
    this.v += accMm * dt;
    this.x += this.v * dt;
    if (Math.abs(this.x) > P.halfRailMm) { this.x = Math.sign(this.x) * P.halfRailMm; this.v = 0; }
    // pendulum (sudut dari tegak, positif condong ke +x)
    const thR = thW * D2R;
    const alpha = ((g * Math.sin(thR) - (accMm / 1000) * Math.cos(thR)) / P.lEq) * R2D - 0.15 * this.w;
    this.w += alpha * dt;
    this.th = wrap180(thW + this.w * dt);
  }
  sample(): TwinSample {
    return {
      actual: this.th,
      output: (this.pwm / 255) * 100,
      roll: this.x,
      pitch: this.v,
      mode: !this.balancing ? "swing-up" : "balancing",
    };
  }
}

// ---------------------------------------------------------------------------
//  Rotary (Furuta): keluaran PID = % percepatan lengan (100 % = 7500 deg/s^2)
//  err = shift - th, shift = Kp_arm*lengan + Kd_arm*laju lengan
// ---------------------------------------------------------------------------
class RotPendSim implements TwinSim {
  th = 180; w = 0; a = 0; av = 0; integ = 0; balancing = false; out = 0;
  reset() { this.th = 180; this.w = 0; this.a = 0; this.av = 0; this.integ = 0; this.balancing = false; this.out = 0; }
  kick() { this.w += 60; }
  step(dt: number, inp: TwinInput) {
    const P = PARAM.rot_pend;
    const g = 9.81;
    const k1 = (3 * g) / (2 * P.lenM); // w0^2
    const k2 = (3 * P.armM) / (2 * P.lenM);
    const thW = wrap180(this.th);
    let accArm = 0; // deg/s^2
    if (inp.running) {
      if (this.balancing) {
        if (Math.abs(thW) > P.exitDeg || Math.abs(this.a) > P.armLimit - 20) { this.balancing = false; this.integ = 0; }
      } else if (Math.abs(thW) < P.enterDeg) {
        this.balancing = true;
      }
      if (this.balancing) {
        const sp = clamp(inp.setpoint, -15, 15);
        const shift = clamp(-(P.kpArm * this.a + P.kdArm * this.av), -10, 10);
        const err = sp + shift - thW;
        this.integ = clamp(this.integ + err * dt, -40, 40);
        this.out = clamp(inp.pid.kp * err + inp.pid.ki * this.integ - inp.pid.kd * this.w, -100, 100);
        accArm = (-this.out / 100) * P.accFull;
      } else {
        const thR = thW * D2R;
        const E = 0.5 * Math.pow((this.w * D2R) / Math.sqrt(k1), 2) + Math.cos(thR) - 1;
        const dir = Math.sign(this.w * Math.cos(thR)) || 1;
        accArm = clamp((E - 0.05) * 20000 * dir, -P.swingAcc, P.swingAcc) - 40 * this.a - 8 * this.av;
        this.out = clamp((-accArm / P.accFull) * 100, -100, 100);
      }
    } else {
      this.balancing = false;
      this.integ = 0;
      this.out = 0;
      accArm = -6 * this.av; // motor mati: lengan berhenti karena gesekan gearbox
    }
    this.av += accArm * dt;
    this.a += this.av * dt;
    if (Math.abs(this.a) > P.armLimit + 10) { this.a = Math.sign(this.a) * (P.armLimit + 10); this.av = 0; }
    const thR = thW * D2R;
    const alpha = (k1 * Math.sin(thR) - k2 * accArm * D2R * Math.cos(thR)) * R2D - 0.2 * this.w;
    this.w += alpha * dt;
    this.th = wrap180(thW + this.w * dt);
  }
  sample(): TwinSample {
    return {
      actual: this.th,
      output: this.out,
      roll: this.a,
      pitch: this.av,
      mode: !this.balancing ? "swing-up" : "balancing",
    };
  }
}

// ---------------------------------------------------------------------------
//  Humanoid: animasi gait sederhana (tanpa dinamika)
// ---------------------------------------------------------------------------
class HumanoidSim implements TwinSim {
  t = 0; push = 0;
  reset() { this.t = 0; this.push = 0; }
  kick() { this.push = 6; }
  step(dt: number) { this.t += dt; this.push *= Math.exp(-dt * 2); }
  gait: HumMode = "idle";
  sample(): TwinSample {
    const walk = this.gait === "walk";
    const sway = this.gait === "balance" ? 1.5 : walk ? 3 : this.gait === "idle" ? 0 : 0.3;
    const roll = sway * Math.sin(this.t * (walk ? 2 * Math.PI * 0.9 : 1.5)) + this.push * Math.sin(this.t * 6);
    const pitch = walk ? 4 + Math.sin(this.t * 8) : this.gait === "idle" ? 0 : 0.5 * Math.sin(this.t * 1.1);
    const g = Math.max(0, GAIT_CODES.indexOf(this.gait));
    return { actual: pitch, output: g, roll, pitch, mode: this.gait };
  }
}

class HumanoidSimWrap extends HumanoidSim {
  step(dt: number, inp?: TwinInput) {
    if (inp) this.gait = inp.gait ?? "idle";
    super.step(dt);
  }
}

export function createSim(f: TwinFamily): TwinSim {
  switch (f) {
    case "ball_beam": return new BallBeamSim();
    case "bi_rotor": return new BiRotorSim();
    case "lin_pend": return new LinPendSim();
    case "rot_pend": return new RotPendSim();
    default: return new HumanoidSimWrap();
  }
}

/** Integrasi dengan langkah kecil supaya stabil di laju gambar berapa pun. */
export function stepSim(sim: TwinSim, dt: number, inp: TwinInput) {
  const n = Math.max(1, Math.ceil(dt / 0.002));
  const h = Math.min(dt, 0.1) / n;
  for (let i = 0; i < n; i++) sim.step(h, inp);
}
