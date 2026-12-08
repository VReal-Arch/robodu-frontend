// Kinematika humanoid ROBODU (robto_v3), porting 1:1 dari
// "Kendali Humanoid/simulasi_urdf_irl.html" (2026-12-07).
// Satuan: mm & derajat (servo), radian hanya di dalam rumus.

export const SERVO_HOME = [0, 85, 87, 108, 70, 120, 60, 85, 95, 80, 85, 180, 40, 90];
export const SERVO_SAFE_MIN = [0, 60, 62, 55, 20, 75, 4, 25, 25, 45, 50, 10, 10, 20];
export const SERVO_SAFE_MAX = [0, 110, 112, 160, 125, 176, 105, 155, 155, 115, 120, 180, 170, 160];

export interface ServoMeta {
  ch: number;
  name: string;
  part: string;
}
export const SERVO_META: (ServoMeta | null)[] = [
  null,
  { ch: 1, name: "Ankle Roll Kiri", part: "left_knee_roll_3" },
  { ch: 2, name: "Ankle Roll Kanan", part: "right_knee_roll_4" },
  { ch: 3, name: "Ankle Pitch Kiri (+1 cm)", part: "left_knee_pitch_5" },
  { ch: 4, name: "Ankle Pitch Kanan (+1 cm)", part: "right_knee_pitch_6" },
  { ch: 5, name: "Knee Pitch Kiri", part: "left_knee_pitch_3" },
  { ch: 6, name: "Knee Pitch Kanan", part: "right_knee_pitch_4" },
  { ch: 7, name: "Hip Pitch Kiri", part: "left_knee_pitch_1" },
  { ch: 8, name: "Hip Pitch Kanan", part: "right_knee_pitch2" },
  { ch: 9, name: "Hip Roll Kiri", part: "left_knee_roll_1" },
  { ch: 10, name: "Hip Roll Kanan", part: "right_knee_roll2" },
  { ch: 11, name: "Arm Pitch Kiri", part: "left_arm_pitch" },
  { ch: 12, name: "Arm Pitch Kanan", part: "right_arm_pitch" },
  { ch: 13, name: "Head Yaw", part: "head_yaw" },
];

// Geometri kinematika robto_v3.ino (mm)
export const HIP_HALF_WIDTH_Y = 34.355;
export const L_HIP_ROLL_TO_PITCH = 34.1;
export const L_THIGH = 54.53;
export const L_SHIN = 46.09;
export const L_ROLL_TO_SOLE = 18.0;
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const CFG_DEFAULT = {
  ankle_h: 55.0,
  comback: 6.0,
  trunkback: 2.5,
  stepx: 18.0,
  liftz: 35.0,
  shifty: 22.0,
  wcrouch: 4.0,
  lcrouch: 6.0,
  pushz: 2.5,
  tilt: 6.5,
  toe: 3.5,
  sag: 3.2,
  wspeed: 480,
  speed: 650,
  settle: 120,
  imu_wait: true,
  imu_hold: 1000,
  imu_tol: 0.8,
  imu_rate: 3.5,
  backlashEnabled: true,
  bl_roll: 1.6,
  bl_pitch: 1.2,
  simSlopDeg: 2.8, // visualisasi slop fisik saat tidak ada IMU asli
  crouch: 3.0,
  deadband: 8.0,
  roll_db: 2.2,
  kp_p: 1.05,
  kp_r: 2.35,
  kd: 0.25,
  kd_r: 0.32,
  ki_p: 0, // suku I (integral) pitch, mm/(°·s); 0 = mati
  ki_r: 0, // suku I (integral) roll
  roll_com: true, // Kp/Ki/Kd roll menggeser pinggul relatif telapak di mode balance (false = robto_v3 asli)
  kp_ar: 0.85,
  kp_hout: 2.4,
  diff_z: 0.95,
  body_r: 0.55,
  r_preload: 1.8,
  autostep: false, // Tier 3 (langkah otomatis) mati sejak 8 Des 2026
  rec_trig: 18.0,
  rec_trig_r: 16.5,
  rec_step: 28.0,
  rec_step_y: 18.0,
  rec_lift: 50.0,
  rec_hip: 10.0,
  rec_follow: 0.68,
  rec_crouch: 9.5,
  rec_hold: 550,
  rec_tol: 1.2,
  cp_db: 4.5,
  cp_trig: 34.0,
  rollDir: -1,
  hipRollDirL: 1,
  hipRollDirR: 1,
  hipDir: 1,
  ankleDir: 1,
  ankleRollDirL: 1,
  stepPitchDir: -1,
  stepRollDir: 1,
  imuYawSign: 1,
};
export type HmCfg = typeof CFG_DEFAULT;
export type HmCfgNumKey = { [K in keyof HmCfg]: HmCfg[K] extends number ? K : never }[keyof HmCfg];

export interface Foot {
  x: number;
  y: number;
  z: number;
  pitchDeg: number;
  rollDeg: number;
}
export interface Pose {
  pelvisX: number;
  pelvisY: number;
  pelvisZ: number;
  bodyPitchDeg: number;
  bodyRollDeg: number;
  footL: Foot;
  footR: Foot;
  armLDeg: number;
  armRDeg: number;
  headDeg: number;
  supportLoad: number;
}

export function makeHomePose(): Pose {
  return {
    pelvisX: 0, pelvisY: 0, pelvisZ: 0,
    bodyPitchDeg: 0, bodyRollDeg: 0,
    footL: { x: 0, y: 0, z: 0, pitchDeg: 0, rollDeg: 0 },
    footR: { x: 0, y: 0, z: 0, pitchDeg: 0, rollDeg: 0 },
    armLDeg: 180, armRDeg: 40, headDeg: 90,
    supportLoad: 0,
  };
}

export function clonePose(p: Pose): Pose {
  return { ...p, footL: { ...p.footL }, footR: { ...p.footR } };
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function quintic(tau: number) {
  const t = clamp(tau, 0, 1);
  return t * t * t * (10 - 15 * t + 6 * t * t);
}
export function deadband(v: number, db: number) {
  if (v > db) return v - db;
  if (v < -db) return v + db;
  return 0;
}

function lerpFoot(a: Foot, b: Foot, t: number): Foot {
  return {
    x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t),
    pitchDeg: lerp(a.pitchDeg, b.pitchDeg, t), rollDeg: lerp(a.rollDeg, b.rollDeg, t),
  };
}
export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return {
    pelvisX: lerp(a.pelvisX, b.pelvisX, t),
    pelvisY: lerp(a.pelvisY, b.pelvisY, t),
    pelvisZ: lerp(a.pelvisZ, b.pelvisZ, t),
    bodyPitchDeg: lerp(a.bodyPitchDeg, b.bodyPitchDeg, t),
    bodyRollDeg: lerp(a.bodyRollDeg, b.bodyRollDeg, t),
    footL: lerpFoot(a.footL, b.footL, t),
    footR: lerpFoot(a.footR, b.footR, t),
    armLDeg: lerp(a.armLDeg, b.armLDeg, t),
    armRDeg: lerp(a.armRDeg, b.armRDeg, t),
    headDeg: lerp(a.headDeg, b.headDeg, t),
    supportLoad: lerp(a.supportLoad, b.supportLoad, t),
  };
}

/** Referensi sudut HOME (lutut 18°), persis updateHomeKinematicsRef di robto_v3.ino. */
export class HomeRef {
  qKnee0 = 18 * DEG2RAD;
  d0 = 0;
  qHip0 = 0;
  qAnkle0 = 0;
  h0 = 0;
  hTotal = 0;
  constructor(cfg: HmCfg) {
    this.update(cfg);
  }
  update(cfg: HmCfg) {
    this.qKnee0 = 18.0 * DEG2RAD;
    this.d0 = Math.sqrt(L_THIGH * L_THIGH + L_SHIN * L_SHIN + 2 * L_THIGH * L_SHIN * Math.cos(this.qKnee0));
    this.qHip0 = Math.atan2(L_SHIN * Math.sin(this.qKnee0), L_THIGH + L_SHIN * Math.cos(this.qKnee0));
    this.qAnkle0 = this.qKnee0 - this.qHip0;
    this.h0 = L_HIP_ROLL_TO_PITCH + this.d0 + cfg.ankle_h;
    this.hTotal = this.h0 + L_ROLL_TO_SOLE;
  }
}

interface LegIK {
  dHipRoll: number;
  dHipPitch: number;
  dKneePitch: number;
  dAnklePitch: number;
  dAnkleRoll: number;
}

export function solveLegIK(cfg: HmCfg, ref: HomeRef, left: boolean, pose: Pose): LegIK {
  const s = left ? 1 : -1;
  const ft = left ? pose.footL : pose.footR;
  const bp = pose.bodyPitchDeg * DEG2RAD;
  const br = pose.bodyRollDeg * DEG2RAD;
  const cbp = Math.cos(bp), sbp = Math.sin(bp);
  const cbr = Math.cos(br), sbr = Math.sin(br);

  const horizSq = (pose.pelvisX - ft.x) ** 2 + (pose.pelvisY - ft.y) ** 2;
  const arcDrop = ref.h0 - Math.sqrt(Math.max(400, ref.h0 * ref.h0 - horizSq));
  const effPelZ = pose.pelvisZ - arcDrop;

  const hy_r = s * HIP_HALF_WIDTH_Y * cbr;
  const hz_r = s * HIP_HALF_WIDTH_Y * sbr;
  const hx_w = pose.pelvisX + hz_r * sbp;
  const hy_w = pose.pelvisY + hy_r;
  const hz_w = ref.hTotal + effPelZ + hz_r * cbp;

  const vx_w = ft.x - hx_w;
  const vy_w = ft.y + s * HIP_HALF_WIDTH_Y - hy_w;
  const vz_w = ft.z - hz_w;

  const vx1 = vx_w * cbp - vz_w * sbp;
  const vy1 = vy_w;
  const vz1 = vx_w * sbp + vz_w * cbp;

  const vx_b = vx1;
  const vy_b = vy1 * cbr + vz1 * sbr;
  const vz_b = -vy1 * sbr + vz1 * cbr;

  const fp = (ft.pitchDeg + pose.bodyPitchDeg) * DEG2RAD;
  const fr = (ft.rollDeg - pose.bodyRollDeg) * DEG2RAD;

  const x_ar = vx_b - L_ROLL_TO_SOLE * Math.sin(fp);
  const y_ar = vy_b - L_ROLL_TO_SOLE * Math.sin(fr) * Math.cos(fp);
  const z_ar = vz_b + L_ROLL_TO_SOLE * Math.cos(fr) * Math.cos(fp);

  const negZ = Math.max(25, -z_ar);
  const q_hr = Math.atan2(y_ar, negZ);
  const r_yz = Math.hypot(y_ar, negZ);
  const maxAr = 21 * DEG2RAD;
  const q_ar = clamp(fr - q_hr, -maxAr, maxAr);

  const x_ap = x_ar - cfg.ankle_h * Math.sin(fp);
  const r_ap = r_yz - L_HIP_ROLL_TO_PITCH - cfg.ankle_h * Math.cos(fp);

  let D = Math.hypot(x_ap, r_ap);
  const D_max = L_THIGH + L_SHIN - 0.15;
  const D_min = Math.abs(L_THIGH - L_SHIN) + 6.0;
  D = clamp(D, D_min, D_max);

  const cosQk = clamp((D * D - L_THIGH * L_THIGH - L_SHIN * L_SHIN) / (2 * L_THIGH * L_SHIN), -1, 1);
  const q_kp = Math.acos(cosQk);
  const alpha = Math.atan2(x_ap, Math.max(10, r_ap));
  const beta = Math.atan2(L_SHIN * Math.sin(q_kp), L_THIGH + L_SHIN * Math.cos(q_kp));
  const q_hp = alpha + beta;
  const q_ap = fp + q_kp - q_hp;

  return {
    dHipRoll: q_hr * RAD2DEG,
    dHipPitch: (q_hp - ref.qHip0) * RAD2DEG,
    dKneePitch: (q_kp - ref.qKnee0) * RAD2DEG,
    dAnklePitch: (q_ap - ref.qAnkle0) * RAD2DEG,
    dAnkleRoll: q_ar * RAD2DEG,
  };
}

/** Pose -> 14 sudut servo (indeks 1..13), persis solveWholeBodyIK di robto_v3. */
export function solveWholeBodyIKToAngles(cfg: HmCfg, ref: HomeRef, pose: Pose, isBalanceMode = false): number[] {
  const q = clonePose(pose);
  let wBias = clamp(-pose.pelvisZ / Math.max(cfg.wcrouch, 2.0), 0, 1);
  if (isBalanceMode) wBias = 0;
  q.pelvisX -= cfg.comback * wBias;
  q.bodyPitchDeg -= cfg.trunkback * wBias;

  const ikL = solveLegIK(cfg, ref, true, q);
  const ikR = solveLegIK(cfg, ref, false, q);

  if (q.supportLoad > 0.05) {
    const w = clamp(q.supportLoad, 0, 1);
    ikL.dHipRoll += cfg.sag * 0.75 * w;
    ikL.dAnkleRoll += cfg.sag * 0.3 * w;
    ikL.dKneePitch -= 2.0 * w * 1.5;
  } else if (q.supportLoad < -0.05) {
    const w = clamp(-q.supportLoad, 0, 1);
    ikR.dHipRoll -= cfg.sag * 0.75 * w;
    ikR.dAnkleRoll -= cfg.sag * 0.3 * w;
    ikR.dKneePitch -= 2.0 * w * 1.5;
  }

  // kompensasi saturasi lutut (robto_v3.ino baris 962-974)
  const kneeL = SERVO_HOME[5] + ikL.dKneePitch;
  const kneeLcl = clamp(kneeL, SERVO_SAFE_MIN[5], SERVO_SAFE_MAX[5]);
  const shortL = ikL.dKneePitch - (kneeLcl - SERVO_HOME[5]);
  ikL.dKneePitch -= shortL;
  ikL.dAnklePitch -= shortL;

  const kneeR = SERVO_HOME[6] - ikR.dKneePitch;
  const kneeRcl = clamp(kneeR, SERVO_SAFE_MIN[6], SERVO_SAFE_MAX[6]);
  const shortR = ikR.dKneePitch - (SERVO_HOME[6] - kneeRcl);
  ikR.dKneePitch -= shortR;
  ikR.dAnklePitch -= shortR;

  const kRoll = cfg.rollDir;
  const out = SERVO_HOME.slice();
  const lim = (ch: number, v: number) => clamp(v, SERVO_SAFE_MIN[ch], SERVO_SAFE_MAX[ch]);
  out[9] = lim(9, SERVO_HOME[9] + cfg.hipRollDirL * kRoll * ikL.dHipRoll);
  out[10] = lim(10, SERVO_HOME[10] + cfg.hipRollDirR * kRoll * ikR.dHipRoll);
  out[1] = lim(1, SERVO_HOME[1] + cfg.ankleRollDirL * kRoll * ikL.dAnkleRoll);
  out[2] = lim(2, SERVO_HOME[2] + kRoll * ikR.dAnkleRoll);

  out[7] = lim(7, SERVO_HOME[7] - cfg.hipDir * ikL.dHipPitch);
  out[5] = lim(5, SERVO_HOME[5] + ikL.dKneePitch);
  out[3] = lim(3, SERVO_HOME[3] + cfg.ankleDir * ikL.dAnklePitch);

  out[8] = lim(8, SERVO_HOME[8] + cfg.hipDir * ikR.dHipPitch);
  out[6] = lim(6, SERVO_HOME[6] - ikR.dKneePitch);
  out[4] = lim(4, SERVO_HOME[4] - cfg.ankleDir * ikR.dAnklePitch);

  out[11] = lim(11, pose.armLDeg);
  out[12] = lim(12, pose.armRDeg);
  out[13] = lim(13, pose.headDeg);
  return out;
}
