// Model kendali humanoid 13 DOF: sendi, bagian badan, pose siap pakai, arah jalan.
// Urutan sendi = kanal PCA9685 1..13. Batas dan arah HARUS sama dengan backend
// (src/robots.ts HUMANOID_JOINT_LIMITS) dan firmware slave (protocol.h HM_BATAS).
//
// Arah anatomis, sama untuk kiri dan kanan:
//   pitch + = maju / menekuk, lutut + = menekuk, pergelangan pitch + = ujung kaki naik,
//   roll + = ke luar, lengan + = ke depan / atas, kepala + = menengok kiri.

export type HumMode = "idle" | "stand" | "balance" | "walk" | "pose";
export type PartKey = "kepala" | "lengan" | "pinggul" | "kaki";
export type Side = "L" | "R" | "C";

export interface JointDef {
  ch: number; // kanal 1..13
  key: string; // nama node di model 3D: HUM_chNN_<key>_<side>
  name: string; // nama sendi
  part: PartKey;
  side: Side;
  min: number;
  max: number;
  plus: string; // arti nilai positif, untuk petunjuk
}

export const JOINTS: JointDef[] = [
  { ch: 1, key: "ankle_roll", name: "Pergelangan roll", part: "kaki", side: "L", min: -25, max: 25, plus: "telapak miring ke luar" },
  { ch: 2, key: "ankle_roll", name: "Pergelangan roll", part: "kaki", side: "R", min: -25, max: 25, plus: "telapak miring ke luar" },
  { ch: 3, key: "ankle_pitch", name: "Pergelangan pitch", part: "kaki", side: "L", min: -45, max: 45, plus: "ujung kaki naik" },
  { ch: 4, key: "ankle_pitch", name: "Pergelangan pitch", part: "kaki", side: "R", min: -45, max: 45, plus: "ujung kaki naik" },
  { ch: 5, key: "knee", name: "Lutut", part: "kaki", side: "L", min: 0, max: 120, plus: "menekuk" },
  { ch: 6, key: "knee", name: "Lutut", part: "kaki", side: "R", min: 0, max: 120, plus: "menekuk" },
  { ch: 7, key: "hip_pitch", name: "Pinggul pitch", part: "pinggul", side: "L", min: -30, max: 90, plus: "paha ke depan" },
  { ch: 8, key: "hip_pitch", name: "Pinggul pitch", part: "pinggul", side: "R", min: -30, max: 90, plus: "paha ke depan" },
  { ch: 9, key: "hip_roll", name: "Pinggul roll", part: "pinggul", side: "L", min: -25, max: 25, plus: "kaki membuka ke luar" },
  { ch: 10, key: "hip_roll", name: "Pinggul roll", part: "pinggul", side: "R", min: -25, max: 25, plus: "kaki membuka ke luar" },
  { ch: 11, key: "arm", name: "Lengan", part: "lengan", side: "L", min: -60, max: 120, plus: "lengan ke depan / atas" },
  { ch: 12, key: "arm", name: "Lengan", part: "lengan", side: "R", min: -60, max: 120, plus: "lengan ke depan / atas" },
  { ch: 13, key: "head", name: "Kepala pan", part: "kepala", side: "C", min: -90, max: 90, plus: "menengok kiri" },
];

export const JOINT_COUNT = JOINTS.length;
export const joint = (ch: number) => JOINTS[ch - 1];
export const ZERO_POSE = (): number[] => Array(JOINT_COUNT).fill(0);

/** Bagian badan, urutan tampil, dan sendi di dalamnya (baris = pasangan kiri/kanan). */
export const PARTS: { key: PartKey; label: string; rows: number[][] }[] = [
  { key: "pinggul", label: "Pinggul", rows: [[7, 8], [9, 10]] },
  { key: "kaki", label: "Kaki", rows: [[5, 6], [3, 4], [1, 2]] },
  { key: "lengan", label: "Lengan", rows: [[11, 12]] },
  { key: "kepala", label: "Kepala", rows: [[13]] },
];

/** Pasangan cermin kiri <-> kanan. */
export function partner(ch: number): number | null {
  if (ch === 13) return null;
  return ch % 2 === 1 ? ch + 1 : ch - 1;
}

export function clampJoint(ch: number, v: number): number {
  const j = joint(ch);
  return Math.round(Math.max(j.min, Math.min(j.max, v)));
}

/** Pose siap pakai. Kaki ditekuk dengan pergelangan = lutut - pinggul supaya telapak tetap datar. */
function pose(p: Partial<Record<number, number>>): number[] {
  const a = ZERO_POSE();
  for (const [ch, v] of Object.entries(p)) a[Number(ch) - 1] = v as number;
  return a;
}
export const POSES: { key: string; label: string; joints: number[] }[] = [
  { key: "tegak", label: "Berdiri tegak", joints: ZERO_POSE() },
  { key: "siap", label: "Siap", joints: pose({ 7: 12, 8: 12, 5: 24, 6: 24, 3: 12, 4: 12 }) },
  { key: "jongkok", label: "Jongkok", joints: pose({ 7: 45, 8: 45, 5: 90, 6: 90, 3: 45, 4: 45 }) },
  { key: "tangan", label: "Tangan ke depan", joints: pose({ 11: 90, 12: 90 }) },
  { key: "angkat", label: "Angkat tangan", joints: pose({ 11: 120, 12: 120 }) },
  { key: "kiri", label: "Tengok kiri", joints: pose({ 13: 45 }) },
  { key: "kanan", label: "Tengok kanan", joints: pose({ 13: -45 }) },
];

// ---------------------------------------------------------------- jalan
export interface WalkCmd {
  vx: number; // -100..100, + = maju
  vy: number; // -100..100, + = geser ke kiri robot
  wz: number; // -100..100, + = putar kiri
  speed: number; // 0..100
  step: number; // 0..100
}
export const WALK_DEFAULT: WalkCmd = { vx: 0, vy: 0, wz: 0, speed: 50, step: 50 };

/** Tombol arah. Kecepatan arah = 100 % x slider kecepatan di firmware. */
export const WALK_DIRS: { key: string; label: string; vx: number; vy: number; wz: number }[] = [
  { key: "putar-kiri", label: "Putar kiri", vx: 0, vy: 0, wz: 100 },
  { key: "maju", label: "Maju", vx: 100, vy: 0, wz: 0 },
  { key: "putar-kanan", label: "Putar kanan", vx: 0, vy: 0, wz: -100 },
  { key: "kiri", label: "Geser kiri", vx: 0, vy: 100, wz: 0 },
  { key: "diam", label: "Di tempat", vx: 0, vy: 0, wz: 0 },
  { key: "kanan", label: "Geser kanan", vx: 0, vy: -100, wz: 0 },
  { key: "mundur", label: "Mundur", vx: -100, vy: 0, wz: 0 },
];

export function walkLabel(w: WalkCmd): string {
  const d = WALK_DIRS.find((x) => x.vx === w.vx && x.vy === w.vy && x.wz === w.wz);
  return d ? d.label : "Arah campuran";
}

// ---------------------------------------------------------------- balancing
/** Gain penyeimbang (dikirim sebagai set_pid). Batas = backend SAFE humanoid. */
export const BALANCE_DEFAULT = { kp: 4, ki: 0, kd: 1 };
export const BALANCE_MAX = { kp: 20, ki: 5, kd: 5 };

export const MODE_INFO: Record<HumMode, { label: string; hint: string }> = {
  idle: { label: "Idle", hint: "Servo dilepas ke pose aman." },
  stand: { label: "Berdiri", hint: "Menahan pose berdiri." },
  balance: { label: "Balancing", hint: "Menjaga badan tegak dari IMU (roll / pitch) memakai gain di bawah." },
  walk: { label: "Walking", hint: "Berjalan sesuai arah, kecepatan, dan tinggi langkah." },
  pose: { label: "Manual", hint: "Atur tiap sendi per bagian badan. Robot mengikuti slider." },
};

/** Kode gait di paket telemetri (byte output) -> mode. */
export const GAIT_CODES: HumMode[] = ["idle", "stand", "balance", "walk", "pose"];
