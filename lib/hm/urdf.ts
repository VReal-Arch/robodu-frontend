import { DEG2RAD, RAD2DEG, clamp, type HmCfg, type HomeRef } from "./kin";
import type { HmEngine } from "./engine";
import {
  type M4, eulerRPYToQuat, mat4AxisAngle, mat4FromQuat, mat4FromRPYXYZ, mat4Identity, mat4Mul, mat4TransformPoint,
} from "./mat4";

// Model URDF humanoid (14 mesh STL "urdf_robodu2", ankle 55 mm) + kinematika
// tampilan, porting dari simulasi_urdf_irl.html (2026-12-07).
// Aset: public/models/hm/robodu_urdf.json (meta) + robodu_urdf.bin (gzip, int16 delta).

export interface UrdfJointDef {
  name: string;
  type: string;
  parent: string;
  child: string;
  xyz: number[];
  rpy: number[];
  axis: number[];
}
export interface UrdfJoint extends UrdfJointDef {
  T_origin: M4;
}
interface MeshMeta {
  link: string;
  vOff: number;
  vCnt: number;
  iOff: number;
  iCnt: number;
  cx: number;
  cy: number;
  cz: number;
  sc: number;
}
export interface UrdfMesh {
  link: string;
  pos: Float32Array;
  idx: Uint16Array;
}
export interface UrdfPack {
  meshes: UrdfMesh[];
  joints: UrdfJoint[];
  tris: number;
}

const BASE = "/models/hm/robodu_urdf";
let packPromise: Promise<UrdfPack> | null = null;

async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (b.length < 2 || b[0] !== 0x1f || b[1] !== 0x8b) return buf; // server sudah membuka gzip
  if (typeof DecompressionStream === "undefined") throw new Error("browser tidak punya DecompressionStream");
  const ds = new DecompressionStream("gzip");
  const stream = new Blob([b]).stream().pipeThrough(ds);
  return new Response(stream).arrayBuffer();
}

/** Muat & bongkar mesh sekali per sesi (dipakai ulang saat halaman dibuka lagi). */
export function loadUrdfPack(): Promise<UrdfPack> {
  if (!packPromise) {
    packPromise = (async () => {
      const [metaRes, binRes] = await Promise.all([fetch(BASE + ".json"), fetch(BASE + ".bin")]);
      if (!metaRes.ok || !binRes.ok) throw new Error(`aset URDF tidak ditemukan (${metaRes.status}/${binRes.status})`);
      const meta = (await metaRes.json()) as { meshes: MeshMeta[]; joints: UrdfJointDef[] };
      const raw = await gunzipIfNeeded(await binRes.arrayBuffer());
      const dv = new DataView(raw);
      let tris = 0;
      const meshes: UrdfMesh[] = meta.meshes.map((m) => {
        const N = m.vCnt, M = m.iCnt;
        const pos = new Float32Array(N * 3);
        const centers = [m.cx, m.cy, m.cz];
        for (let ax = 0; ax < 3; ax++) {
          let acc = 0;
          const base = m.vOff + ax * N * 2;
          for (let k = 0; k < N; k++) {
            acc = ((acc + dv.getInt16(base + k * 2, true)) << 16) >> 16;
            pos[k * 3 + ax] = centers[ax] + acc * m.sc;
          }
        }
        const idx = new Uint16Array(M);
        let iacc = 0;
        for (let k = 0; k < M; k++) {
          iacc = (iacc + dv.getUint16(m.iOff + k * 2, true)) & 0xffff;
          idx[k] = iacc;
        }
        tris += M / 3;
        return { link: m.link, pos, idx };
      });
      const joints = meta.joints.map((j) => ({
        ...j,
        T_origin: mat4FromRPYXYZ(j.rpy[0], j.rpy[1], j.rpy[2], j.xyz[0], j.xyz[1], j.xyz[2]),
      }));
      return { meshes, joints, tris };
    })().catch((e) => {
      packPromise = null;
      throw e;
    });
  }
  return packPromise;
}

/** Ch1..Ch13 -> sudut sendi URDF (radian), termasuk postur lutut HOME 18°. */
export function servoAnglesToUrdfJoints(cfg: HmCfg, ref: HomeRef, ch: number[]): Record<string, number> {
  return {
    left_knee_roll_1: ((ch[9] - 80.0) / (cfg.hipRollDirL * cfg.rollDir)) * DEG2RAD,
    left_knee_pitch_1: ref.qHip0 + ((85.0 - ch[7]) / cfg.hipDir) * DEG2RAD,
    left_knee_pitch_3: -ref.qKnee0 - (ch[5] - 120.0) * DEG2RAD,
    left_knee_pitch_5: ref.qAnkle0 + ((ch[3] - 108.0) / cfg.ankleDir) * DEG2RAD,
    left_knee_roll_3: ((ch[1] - 85.0) / (cfg.ankleRollDirL * cfg.rollDir)) * DEG2RAD,

    right_knee_roll2: -((ch[10] - 85.0) / (cfg.hipRollDirR * cfg.rollDir)) * DEG2RAD,
    right_knee_pitch2: ref.qHip0 + ((ch[8] - 95.0) / cfg.hipDir) * DEG2RAD,
    right_knee_pitch_4: -ref.qKnee0 - (60.0 - ch[6]) * DEG2RAD,
    right_knee_pitch_6: ref.qAnkle0 + ((70.0 - ch[4]) / cfg.ankleDir) * DEG2RAD,
    right_knee_roll_4: -((ch[2] - 87.0) / cfg.rollDir) * DEG2RAD,

    left_arm_pitch: -(180.0 - ch[11]) * DEG2RAD,
    right_arm_pitch: (ch[12] - 40.0) * DEG2RAD,
    head_yaw: (ch[13] - 90.0) * DEG2RAD,
  };
}

export function computeFK(joints: UrdfJoint[], cfg: HmCfg, q: Record<string, number>): Record<string, M4> {
  const T: Record<string, M4> = { base_link: mat4Identity() };
  for (const j of joints) {
    let To = j.T_origin;
    // tinggi bracket ankle_h bisa diubah live
    if (j.name === "left_knee_roll_3" || j.name === "right_knee_roll_4") {
      To = mat4FromRPYXYZ(j.rpy[0], j.rpy[1], j.rpy[2], j.xyz[0], -(cfg.ankle_h * 0.001), j.xyz[2]);
    }
    T[j.child] = mat4Mul(T[j.parent], mat4Mul(To, mat4AxisAngle(j.axis, q[j.name] || 0)));
  }
  return T;
}

// sudut telapak bawah di kerangka lokal sole link (y = -0,0181 m = permukaan bawah)
const SOLE_CORNERS_L = [
  [-0.018, -0.0181, -0.082], [0.052, -0.0181, -0.082],
  [-0.018, -0.0181, 0.037], [0.052, -0.0181, 0.037],
];
const SOLE_CORNERS_R = [
  [-0.052, -0.0181, -0.082], [0.018, -0.0181, -0.082],
  [-0.052, -0.0181, 0.037], [0.018, -0.0181, 0.037],
];

export interface Grounded {
  T_world: Record<string, M4>;
  pitchDeg: number;
  rollDeg: number;
  yawDeg: number;
  quat: [number, number, number, number];
  clearLm: number;
  clearRm: number;
  comWorld: [number, number, number];
  cornersL: number[][];
  cornersR: number[][];
}

export interface FrameOpts {
  flipActualRoll: boolean;
  worldWalk: boolean;
}

/** Tempelkan telapak kaki tumpu rata di lantai Z = 0 (model ideal) / pakai IMU (model aktual). */
export function computeGrounded(
  eng: HmEngine,
  T_base: Record<string, M4>,
  mode: "ideal" | "actual",
  yStage: number,
  opts: FrameOpts,
): Grounded {
  const st = eng.st, cfg = eng.cfg;
  const prFromSole = (T: M4) => {
    const ux = T[4], uy = T[5], uz = Math.max(0.2, T[6]);
    return { pitch: Math.atan2(-ux, uz), roll: Math.atan2(uy, uz) };
  };
  const pL_b = mat4TransformPoint(T_base.left_knee_roll_3, 0.017, -0.0181, -0.022);
  const pR_b = mat4TransformPoint(T_base.right_knee_roll_4, -0.017, -0.0181, -0.022);
  const dz = pL_b[2] - pR_b[2];
  const wL = clamp(0.5 - dz / 0.014, 0, 1);
  const wR = 1 - wL;
  const prL = prFromSole(T_base.left_knee_roll_3);
  const prR = prFromSole(T_base.right_knee_roll_4);
  let pitch = wL * prL.pitch + wR * prR.pitch;
  let roll = wL * prL.roll + wR * prR.roll;
  let yaw = 0;
  let quat: [number, number, number, number];

  if (mode === "actual") {
    const vis = opts.flipActualRoll ? -1 : 1;
    if (eng.live) {
      pitch = st.imuPitch * DEG2RAD;
      roll = vis * st.imuRoll * DEG2RAD;
      yaw = st.imuYaw * DEG2RAD;
      quat = vis === 1 ? [...st.quat] : eulerRPYToQuat(roll, pitch, yaw);
    } else {
      // tanpa IMU asli: visualisasi sag backlash + slider dorongan
      const single = Math.abs(wL - wR);
      const slopDir = wL > wR ? 1 : -1;
      const rDeg = roll * RAD2DEG + slopDir * cfg.simSlopDeg * single + vis * st.simDisturbRoll;
      const pDeg = pitch * RAD2DEG + cfg.simSlopDeg * 0.45 * single + st.simDisturbPitch;
      const yDeg = cfg.imuYawSign * st.simDisturbYaw;
      pitch = pDeg * DEG2RAD;
      roll = rDeg * DEG2RAD;
      yaw = yDeg * DEG2RAD;
      quat = eulerRPYToQuat(roll, pitch, yaw);
    }
  } else {
    quat = eulerRPYToQuat(roll, pitch, 0);
  }

  const R = mat4FromQuat(quat[0], quat[1], quat[2], quat[3]);
  const T_rot: Record<string, M4> = {};
  for (const k in T_base) T_rot[k] = mat4Mul(R, T_base[k]);

  let minZ = Infinity, minZL = Infinity, minZR = Infinity;
  const wcL: number[][] = [], wcR: number[][] = [];
  for (const c of SOLE_CORNERS_L) {
    const p = mat4TransformPoint(T_rot.left_knee_roll_3, c[0], c[1], c[2]);
    wcL.push(p);
    minZL = Math.min(minZL, p[2]);
  }
  for (const c of SOLE_CORNERS_R) {
    const p = mat4TransformPoint(T_rot.right_knee_roll_4, c[0], c[1], c[2]);
    wcR.push(p);
    minZR = Math.min(minZR, p[2]);
  }
  minZ = Math.min(minZL, minZR);

  const cL = mat4TransformPoint(T_rot.left_knee_roll_3, 0.017, -0.0181, -0.022);
  const cR = mat4TransformPoint(T_rot.right_knee_roll_4, -0.017, -0.0181, -0.022);
  const key = mode === "ideal" ? "plantedIdeal" : "plantedActual";
  if (minZR - minZL > 0.003) st[key] = "L";
  else if (minZL - minZR > 0.003) st[key] = "R";
  else if (Math.abs(pL_b[0] - pR_b[0]) < 0.004 && Math.abs(pL_b[1] - pR_b[1] - 0.094) < 0.006) st[key] = "both";

  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const nomLx = -0.047 * sy, nomLy = 0.047 * cy;
  const nomRx = 0.047 * sy, nomRy = -0.047 * cy;
  const planted = st[key];
  const ax = planted === "L" ? nomLx - cL[0] : planted === "R" ? nomRx - cR[0] : wL * (nomLx - cL[0]) + wR * (nomRx - cR[0]);
  const ay = planted === "L" ? nomLy - cL[1] : planted === "R" ? nomRy - cR[1] : wL * (nomLy - cL[1]) + wR * (nomRy - cR[1]);
  const anchorX = ax + (opts.worldWalk ? st.worldOffsetX : 0);
  const anchorY = ay + yStage;
  const shiftZ = -minZ;

  const T_trans = mat4FromRPYXYZ(0, 0, 0, anchorX, anchorY, shiftZ);
  const T_world: Record<string, M4> = {};
  for (const k in T_rot) T_world[k] = mat4Mul(T_trans, T_rot[k]);

  return {
    T_world,
    pitchDeg: pitch * RAD2DEG,
    rollDeg: roll * RAD2DEG,
    yawDeg: yaw * RAD2DEG,
    quat,
    clearLm: (minZL - minZ) * 1000,
    clearRm: (minZR - minZ) * 1000,
    comWorld: [anchorX + T_rot.base_link[12], anchorY + T_rot.base_link[13], shiftZ + 0.04],
    cornersL: wcL.map((p) => [p[0] + anchorX, p[1] + anchorY, 0.001]),
    cornersR: wcR.map((p) => [p[0] + anchorX, p[1] + anchorY, 0.001]),
  };
}

export type ViewMode = "split" | "overlay" | "ideal";
export interface HmFrame {
  ideal: Grounded;
  actual: Grounded;
}

export const SPLIT_Y = 0.135;

/** Satu frame tampilan: FK dari sudut servo aktif + odometri jejak maju. */
export function computeFrame(eng: HmEngine, joints: UrdfJoint[], view: ViewMode, opts: FrameOpts): HmFrame {
  const st = eng.st;
  const q = servoAnglesToUrdfJoints(eng.cfg, eng.ref, st.ch);
  const T_base = computeFK(joints, eng.cfg, q);

  const relSwingX = T_base.right_knee_roll_4[12] - T_base.left_knee_roll_3[12];
  const zl = T_base.left_knee_roll_3[14], zr = T_base.right_knee_roll_4[14];
  const supp = zl < zr - 0.004 ? "L" : zr < zl - 0.004 ? "R" : "both";
  if (supp !== st.prevSupportSide && supp !== "both") {
    st.worldOffsetX += clamp(Math.abs(st.prevRelSwingX) * 0.45, 0, 0.03);
  }
  st.prevSupportSide = supp;
  st.prevRelSwingX = relSwingX;

  const split = view === "split";
  return {
    ideal: computeGrounded(eng, T_base, "ideal", split ? -SPLIT_Y : 0, opts),
    actual: computeGrounded(eng, T_base, "actual", split ? SPLIT_Y : 0, opts),
  };
}
