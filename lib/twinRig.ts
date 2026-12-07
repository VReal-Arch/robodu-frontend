import { Object3D, Quaternion, Vector3, Mesh, BoxGeometry, MeshBasicMaterial } from "three";
import type { TwinFamily, TwinSample } from "@/lib/twinSim";
import { GAIT_CODES, JOINTS, type HumMode, type WalkCmd } from "@/lib/humanoid";
import { beamFromMotor, crankPhi, PHI0 } from "@/lib/bbLinkage";

// Menggerakkan sendi model 3D (GLB hasil Blender, folder public/models/twin) dari
// sampel twin yang sama dengan gambar 2D. Nama node dan sumbu sendi sesuai
// 3D_Trainer_Kit/README.md. glTF memakai Y-up: sumbu Blender (x, y, z) menjadi
// three.js (x, z, -y). Semua sendi bernilai 0 di pose rest model.

export const MODEL_URL: Record<TwinFamily, string> = {
  ball_beam: "/models/twin/robodu_ball_beam.glb",
  bi_rotor: "/models/twin/robodu_birotor.glb",
  lin_pend: "/models/twin/robodu_linear_pendulum.glb",
  rot_pend: "/models/twin/robodu_rotary_pendulum.glb",
  humanoid: "/models/twin/robodu_humanoid.glb",
};

/** Arah kamera awal per kit (derajat): azimut dari depan, elevasi, fill = jarak relatif (1 = pas). */
// up = ruang tambahan di atas model (mm): pendulum yang ditegakkan menjulang di atas pose rest-nya.
export const VIEW: Record<TwinFamily, { az: number; el: number; fill: number; up?: number }> = {
  ball_beam: { az: -18, el: 14, fill: 1.3 },
  bi_rotor: { az: -22, el: 12, fill: 1.35 },
  lin_pend: { az: -26, el: 16, fill: 1.15, up: 300 },
  rot_pend: { az: -36, el: 18, fill: 1.2, up: 200 },
  humanoid: { az: -24, el: 8, fill: 1.05 },
};

export interface RigInput {
  s: TwinSample;
  running: boolean;
  setpoint: number;
  t: number; // detik sejak halaman dibuka (untuk animasi gait/propeller)
  dt: number;
  /** Humanoid: mode yang berlaku, sudut sendi mode Manual, dan perintah jalan. */
  hum?: { mode: HumMode; joints: number[]; walk: WalkCmd };
}

const D2R = Math.PI / 180;
const MM = 0.001;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Sumbu Blender -> sumbu three.js */
const AX = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 0, -1), Z: new Vector3(0, 1, 0) };
type Axis = keyof typeof AX;

interface Joint { node: Object3D; q0: Quaternion; p0: Vector3; }

/** Rig satu kit: simpan node sendi dan pose rest-nya, lalu `apply()` tiap frame. */
export class KitRig {
  private j: Record<string, Joint> = {};
  private tmpQ = new Quaternion();
  private propSpin = { L: 0, R: 0, wL: 0, wR: 0 };
  private ballRoll = 0;
  private lastBallX = NaN;
  private spMarker: Mesh | null = null;
  private yaw = 0;
  private gaitPhase = 0;
  private sm: number[] = Array(13).fill(0); // sudut sendi yang dihaluskan (mode Manual)

  constructor(readonly family: TwinFamily, readonly root: Object3D) {
    // Model GLB di-cache dan dipakai ulang saat kembali ke kit yang sama. Pose rest
    // disimpan sekali di userData; tanpa itu pose terakhir rig lama dianggap rest
    // dan sudutnya menumpuk tiap pindah tab (twin baru benar setelah refresh).
    root.traverse((o) => {
      if (/_(joint|root|cart|pivot|ball|pin)$|^(BB|BR|LIN|ROT|HUM)_|^HUM_ch/.test(o.name)) {
        const ud = o.userData as { rigQ0?: Quaternion; rigP0?: Vector3 };
        if (!ud.rigQ0) ud.rigQ0 = o.quaternion.clone();
        if (!ud.rigP0) ud.rigP0 = o.position.clone();
        o.quaternion.copy(ud.rigQ0);
        o.position.copy(ud.rigP0);
        this.j[o.name] = { node: o, q0: ud.rigQ0, p0: ud.rigP0 };
      }
    });
    if (family === "ball_beam") this.addSetpointMarker();
  }

  /**
   * Kembalikan semua sendi ke pose rest. Dipanggil sebelum model cache dipakai
   * rig lain (ganti kit, Twin3D dilepas), supaya tidak ada pose sisa yang ikut
   * terbawa: bounding box untuk bingkai kamera pun dihitung dari pose rest.
   */
  restore() {
    for (const jt of Object.values(this.j)) {
      jt.node.quaternion.copy(jt.q0);
      jt.node.position.copy(jt.p0);
    }
    this.root.updateMatrixWorld(true);
  }

  private rot(name: string, axis: Axis, rad: number) {
    const jt = this.j[name];
    if (!jt) return;
    this.tmpQ.setFromAxisAngle(AX[axis], rad);
    jt.node.quaternion.copy(jt.q0).multiply(this.tmpQ);
  }

  /** Geser sepanjang X dari posisi rest (mm). */
  private moveX(name: string, mm: number) {
    const jt = this.j[name];
    if (!jt) return;
    jt.node.position.set(jt.p0.x + mm * MM, jt.p0.y, jt.p0.z);
  }

  /** Taruh di X lokal absolut (mm), Y/Z tetap seperti rest. */
  private setX(name: string, mm: number) {
    const jt = this.j[name];
    if (!jt) return;
    jt.node.position.set(mm * MM, jt.p0.y, jt.p0.z);
  }

  private addSetpointMarker() {
    const beam = this.j.BB_beam_joint?.node;
    if (!beam) return;
    const old = beam.getObjectByName("BB_setpoint_marker");
    if (old instanceof Mesh) { this.spMarker = old; return; }
    const m = new Mesh(
      new BoxGeometry(0.0016, 0.03, 0.0012),
      new MeshBasicMaterial({ color: 0x8ff5ea, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    m.name = "BB_setpoint_marker";
    m.renderOrder = 2;
    // di depan penggaris (Blender y = -6 mm -> three z = +6 mm), tinggi penggaris z -4..18 mm
    m.position.set(0, 0.007, 0.0065);
    beam.add(m);
    this.spMarker = m;
  }

  apply(inp: RigInput) {
    switch (this.family) {
      case "ball_beam": return this.ballBeam(inp);
      case "bi_rotor": return this.biRotor(inp);
      case "lin_pend": return this.linPend(inp);
      case "rot_pend": return this.rotPend(inp);
      case "humanoid": return this.humanoid(inp);
    }
  }

  // ---------------------------------------------------------------- Ball & Beam
  // actual = posisi bola (cm, 0 = tengah bilah, + = menjauhi sensor ToF di ujung kanan)
  // output = sudut MOTOR/engkol (°, 0 = bilah datar, + = ujung engkol naik). Sudut
  // bilah jauh lebih kecil (±4° untuk motor -6..20°), dihitung dari geometri engkol.
  private ballBeam({ s, setpoint }: RigInput) {
    const th = beamFromMotor(s.output) * D2R;
    this.rot("BB_beam_joint", "Y", th);
    this.rot("BB_crank_joint", "Y", -(crankPhi(th) - PHI0));
    // penggaris 0..27 cm, tengah bilah = 13,5 cm; sensor di sisi 27 cm
    const xr = (cm: number) => -338 + 10 * (13.5 - clamp(cm, -14, 14));
    const bx = xr(s.actual);
    this.setX("BB_ball", bx);
    const ball = this.j.BB_ball?.node.children[0];
    if (ball) {
      if (isFinite(this.lastBallX)) this.ballRoll -= ((bx - this.lastBallX) * MM) / 0.0095;
      this.lastBallX = bx;
      ball.quaternion.setFromAxisAngle(AX.Y, this.ballRoll);
    }
    if (this.spMarker) this.spMarker.position.x = xr(setpoint) * MM;
    // con-rod: dari pasak engkol, sumbu +Y lokalnya diarahkan ke pasak bilah
    const rod = this.j.BB_conrod?.node;
    const pc = this.j.BB_crank_pin?.node;
    const pb = this.j.BB_beam_pin?.node;
    if (rod && pc && pb && rod.parent) {
      rod.parent.updateMatrixWorld(true);
      const a = rod.parent.worldToLocal(pc.getWorldPosition(new Vector3()));
      const b = rod.parent.worldToLocal(pb.getWorldPosition(new Vector3()));
      rod.position.copy(a);
      rod.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize());
    }
  }

  // ---------------------------------------------------------------- Bi-rotor
  // actual = sudut batang (°, + = sisi kanan naik), output = selisih thrust (%)
  private biRotor({ s, running, dt }: RigInput) {
    this.rot("BR_pivot", "Y", -clamp(s.actual, -50, 50) * D2R);
    const u = clamp(s.output, -100, 100);
    const target = (side: 1 | -1) => (running ? (9 + side * u * 0.03) * 2 * Math.PI : 0);
    const k = 1 - Math.exp(-dt * 3);
    this.propSpin.wL += (target(1) - this.propSpin.wL) * k;
    this.propSpin.wR += (target(-1) - this.propSpin.wR) * k;
    this.propSpin.L += this.propSpin.wL * dt;
    this.propSpin.R -= this.propSpin.wR * dt;
    this.rot("BR_prop_L", "Z", this.propSpin.L);
    this.rot("BR_prop_R", "Z", this.propSpin.R);
  }

  // ---------------------------------------------------------------- Linear pendulum
  // actual = sudut pendulum (°, 0 = tegak, ±180 = menggantung), roll = posisi kereta (mm)
  private linPend({ s }: RigInput) {
    this.moveX("LIN_cart", clamp(s.roll, -200, 200));
    this.rot("LIN_pend_joint", "Y", (s.actual + 180) * D2R);
  }

  // ---------------------------------------------------------------- Rotary pendulum
  // actual = sudut pendulum (°, 0 = tegak), roll = sudut lengan (°)
  private rotPend({ s }: RigInput) {
    this.rot("ROT_arm_joint", "Z", -clamp(s.roll, -135, 135) * D2R);
    this.rot("ROT_pend_joint", "Y", (s.actual + 180) * D2R);
  }

  // ---------------------------------------------------------------- Humanoid
  // Telemetri humanoid hanya berisi gait (output 0..4) dan roll/pitch badan dari IMU.
  // Mode Manual memakai sudut sendi yang dikirim (robot mengikuti perintah itu),
  // mode lain dianimasikan dari gait; seluruh badan dimiringkan sesuai IMU.
  private humanoid({ s, t, dt, hum }: RigInput) {
    const mode: HumMode = hum?.mode ?? GAIT_CODES[clamp(Math.round(s.output), 0, 4)] ?? "idle";
    // sudut anatomis per kanal (derajat), lihat lib/humanoid.ts
    const a = Array(13).fill(0) as number[];
    let head = 0;
    if (mode === "pose" && hum) {
      const k = 1 - Math.exp(-dt * 10);
      for (let i = 0; i < 13; i++) this.sm[i] += (hum.joints[i] - this.sm[i]) * k;
      for (let i = 0; i < 13; i++) a[i] = this.sm[i];
      head = a[12];
    } else {
      // mode lain berangkat dari pose sekarang supaya peralihan dari Manual halus
      for (let i = 0; i < 13; i++) this.sm[i] *= 1 - Math.min(1, dt * 4);
      const hip = mode === "idle" ? 0 : 6;
      const knee = mode === "idle" ? 0 : 12;
      let lift = [0, 0], stride = [0, 0], sway = 0, arm = [0, 0], side = [0, 0];
      if (mode === "balance") {
        sway = 2.2 * Math.sin(t * 1.6);
        arm = [4 * Math.sin(t * 0.8), -4 * Math.sin(t * 0.8)];
      }
      if (mode === "walk") {
        const w = hum?.walk ?? { vx: 0, vy: 0, wz: 0, speed: 50, step: 50 };
        const f = 0.5 + 0.8 * (w.speed / 100);
        this.gaitPhase += 2 * Math.PI * f * dt;
        const ph = this.gaitPhase;
        const st = 0.4 + 0.6 * (w.step / 100);
        sway = 5 * Math.sin(ph);
        lift = [Math.max(0, -Math.sin(ph)) * 30 * st, Math.max(0, Math.sin(ph)) * 30 * st];
        const fwd = (w.vx / 100) * 10 * Math.cos(ph);
        stride = [fwd, -fwd];
        side = [(w.vy / 100) * 7 * lift[0] / 30, (-w.vy / 100) * 7 * lift[1] / 30];
        arm = [-14 * Math.cos(ph) * Math.sign(w.vx || 1), 14 * Math.cos(ph) * Math.sign(w.vx || 1)];
        head = 4 * Math.sin(ph * 0.5);
        this.yaw += (w.wz / 100) * 25 * dt;
      }
      // kanal: 1/2 ankle roll, 3/4 ankle pitch, 5/6 knee, 7/8 hip pitch, 9/10 hip roll, 11/12 arm
      for (const [L, i] of [[0, 0], [1, 1]] as const) {
        const hp = hip + 15 * (lift[i] / 30) + stride[i];
        const kn = knee + lift[i];
        a[6 + L] = hp;
        a[4 + L] = kn;
        a[2 + L] = kn - hp; // telapak tetap datar
        a[8 + L] = (L === 0 ? sway : -sway) + side[i];
        a[0 + L] = -a[8 + L];
        a[10 + L] = arm[i];
      }
      for (let i = 0; i < 13; i++) a[i] += this.sm[i];
    }
    // sudut anatomis -> sumbu model (tanda per sendi, kiri/kanan dicerminkan untuk roll)
    for (const jd of JOINTS) {
      const v = a[jd.ch - 1] * D2R;
      const nm = jd.side === "C" ? "HUM_ch13_head" : jd.key === "arm" ? `HUM_ch${jd.ch}_arm_${jd.side}`
        : `HUM_ch${String(jd.ch).padStart(2, "0")}_${jd.key}_${jd.side}`;
      const mirror = jd.side === "L" ? -1 : 1;
      switch (jd.key) {
        case "hip_pitch": case "ankle_pitch": case "arm": this.rot(nm, "X", -v); break;
        case "knee": this.rot(nm, "X", v); break;
        case "hip_roll": case "ankle_roll": this.rot(nm, "Y", mirror * v); break;
        case "head": this.rot(nm, "Z", (mode === "pose" ? a[12] : head) * D2R); break;
      }
    }
    // badan turun mengikuti kaki tumpu (yang paling lurus)
    const drop = (h: number, k: number) => 80 * (1 - Math.cos(h * D2R)) + 96 * (1 - Math.cos((k - h) * D2R));
    const torso = this.j.HUM_torso;
    if (torso) torso.node.position.y = torso.p0.y - Math.min(drop(a[6], a[4]), drop(a[7], a[5])) * MM;
    // kemiringan badan dari IMU + putaran saat berjalan, poros di lantai
    const root = this.j.HUM_root;
    if (root) {
      const q = new Quaternion().setFromAxisAngle(AX.Z, this.yaw * D2R);
      q.multiply(new Quaternion().setFromAxisAngle(AX.Y, clamp(s.roll, -40, 40) * D2R));
      q.multiply(new Quaternion().setFromAxisAngle(AX.X, clamp(s.pitch, -40, 40) * D2R));
      root.node.quaternion.copy(root.q0).multiply(q);
    }
  }
}
