import { Object3D, Quaternion, Vector3, Mesh, BoxGeometry, MeshBasicMaterial } from "three";
import type { TwinFamily, TwinSample } from "@/lib/twinSim";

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
export const VIEW: Record<TwinFamily, { az: number; el: number; fill: number }> = {
  ball_beam: { az: -18, el: 14, fill: 1.02 },
  bi_rotor: { az: -22, el: 12, fill: 1.15 },
  lin_pend: { az: -26, el: 16, fill: 1.02 },
  rot_pend: { az: -36, el: 18, fill: 1.1 },
  humanoid: { az: -24, el: 8, fill: 1.1 },
};

export interface RigInput {
  s: TwinSample;
  running: boolean;
  setpoint: number;
  t: number; // detik sejak halaman dibuka (untuk animasi gait/propeller)
  dt: number;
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

  constructor(readonly family: TwinFamily, readonly root: Object3D) {
    root.traverse((o) => {
      if (/_(joint|root|cart|pivot|ball|pin)$|^(BB|BR|LIN|ROT|HUM)_|^HUM_ch/.test(o.name)) {
        this.j[o.name] = { node: o, q0: o.quaternion.clone(), p0: o.position.clone() };
      }
    });
    if (family === "ball_beam") this.addSetpointMarker();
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
  // output = sudut bilah (°, + = ujung kiri naik / sisi sensor turun)
  private ballBeam({ s, setpoint }: RigInput) {
    const th = clamp(s.output, -10, 22) * D2R;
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
  // Telemetri humanoid hanya berisi gait (output 0..3) dan roll/pitch badan dari IMU,
  // jadi sendi dianimasikan dari gait, lalu seluruh badan dimiringkan sesuai IMU.
  private humanoid({ s, t }: RigInput) {
    const gait = (["idle", "stand", "balance", "walk"] as const)[clamp(Math.round(s.output), 0, 3)] ?? "idle";
    const L = { hip: 0, knee: 0, roll: 0, aroll: 0, arm: 0 };
    const R = { ...L };
    let head = 0;
    if (gait !== "idle") {
      L.hip = R.hip = -6;
      L.knee = R.knee = 12;
    }
    if (gait === "balance") {
      const sway = 2.2 * Math.sin(t * 1.6);
      L.roll = R.roll = sway;
      L.aroll = R.aroll = -sway;
      L.arm = -4 * Math.sin(t * 0.8);
      R.arm = -L.arm;
    }
    if (gait === "walk") {
      const w = 2 * Math.PI * 0.9 * t;
      const sway = 5 * Math.sin(w);
      L.roll = R.roll = sway;
      L.aroll = R.aroll = -sway;
      const liftL = Math.max(0, -Math.sin(w));
      const liftR = Math.max(0, Math.sin(w));
      const stride = 9 * Math.cos(w);
      L.knee = 12 + 30 * liftL;
      R.knee = 12 + 30 * liftR;
      L.hip = -6 - 15 * liftL - stride;
      R.hip = -6 - 15 * liftR + stride;
      L.arm = 14 * Math.cos(w);
      R.arm = -L.arm;
      head = 4 * Math.sin(w * 0.5);
    }
    const leg = (side: "L" | "R", v: typeof L) => {
      const c = side === "L" ? { hr: 9, hp: 7, kn: 5, ap: 3, ar: 1 } : { hr: 10, hp: 8, kn: 6, ap: 4, ar: 2 };
      const nm = (ch: number, j: string) => `HUM_ch${String(ch).padStart(2, "0")}_${j}_${side}`;
      this.rot(nm(c.hr, "hip_roll"), "Y", v.roll * D2R);
      this.rot(nm(c.hp, "hip_pitch"), "X", v.hip * D2R);
      this.rot(nm(c.kn, "knee"), "X", v.knee * D2R);
      this.rot(nm(c.ap, "ankle_pitch"), "X", -(v.hip + v.knee) * D2R);
      this.rot(nm(c.ar, "ankle_roll"), "Y", v.aroll * D2R);
    };
    leg("L", L);
    leg("R", R);
    this.rot("HUM_ch11_arm_L", "X", -L.arm * D2R);
    this.rot("HUM_ch12_arm_R", "X", -R.arm * D2R);
    this.rot("HUM_ch13_head", "Z", head * D2R);
    // badan turun mengikuti kaki tumpu (kaki yang paling lurus)
    const drop = (v: typeof L) => 80 * (1 - Math.cos(v.hip * D2R)) + 96 * (1 - Math.cos((v.hip + v.knee) * D2R));
    const torso = this.j.HUM_torso;
    if (torso) torso.node.position.y = torso.p0.y - Math.min(drop(L), drop(R)) * MM;
    // kemiringan badan dari IMU (roll ke samping, pitch ke depan/belakang), poros di lantai
    const root = this.j.HUM_root;
    if (root) {
      const q = new Quaternion().setFromAxisAngle(AX.Y, clamp(s.roll, -40, 40) * D2R);
      q.multiply(new Quaternion().setFromAxisAngle(AX.X, clamp(s.pitch, -40, 40) * D2R));
      root.node.quaternion.copy(root.q0).multiply(q);
    }
  }
}

// ---------------------------------------------------------------- engkol Ball & Beam
// Sama dengan bb_pose() di 3D_Trainer_Kit/scripts/ballbeam.py (satuan mm, bidang XZ Blender).
const BB = { PIV: [220, 170], MC: [-236, 146.7], CR: 74.3, CL: 83.7, PIN: [-374, -18.6] } as const;
function crankPhi(th: number) {
  const bx = BB.PIV[0] + BB.PIN[0] * Math.cos(th) + BB.PIN[1] * Math.sin(th);
  const bz = BB.PIV[1] - BB.PIN[0] * Math.sin(th) + BB.PIN[1] * Math.cos(th);
  const dx = bx - BB.MC[0];
  const dz = bz - BB.MC[1];
  const dd = Math.hypot(dx, dz);
  const k = (BB.CR ** 2 + dd ** 2 - BB.CL ** 2) / (2 * BB.CR);
  return Math.atan2(dz, dx) - Math.acos(clamp(k / dd, -1, 1));
}
const PHI0 = crankPhi(0);
