// Ball & Beam: stepper memutar engkol, engkol mendorong ujung bilah lewat
// batang penghubung. Firmware mengirim sudut MOTOR (derajat, 0 = bilah datar,
// hasil kalibrasi), bukan sudut bilah. Modul ini mengubah sudut motor menjadi
// sudut bilah dengan geometri yang sama dengan model 3D
// (3D_Trainer_Kit/scripts/ballbeam.py, satuan mm, bidang XZ Blender).

const D2R = Math.PI / 180;
const BB = { PIV: [220, 170], MC: [-236, 146.7], CR: 74.3, CL: 83.7, PIN: [-374, -18.6] } as const;

/** Sudut engkol (rad) yang membuat bilah bersudut th (rad, + = ujung engkol naik). */
export function crankPhi(th: number) {
  const bx = BB.PIV[0] + BB.PIN[0] * Math.cos(th) + BB.PIN[1] * Math.sin(th);
  const bz = BB.PIV[1] - BB.PIN[0] * Math.sin(th) + BB.PIN[1] * Math.cos(th);
  const dx = bx - BB.MC[0];
  const dz = bz - BB.MC[1];
  const dd = Math.hypot(dx, dz);
  const k = (BB.CR ** 2 + dd ** 2 - BB.CL ** 2) / (2 * BB.CR);
  return Math.atan2(dz, dx) - Math.acos(Math.max(-1, Math.min(1, k / dd)));
}
export const PHI0 = crankPhi(0);

// Tabel sudut bilah -> sudut motor (derajat), dibalik dengan pencarian biner.
// SIGN membuat motor + = bilah + (ujung engkol naik), sama dengan firmware.
const TH_MAX = 14;
const N = 561;
const TH: number[] = [];
const MOT: number[] = [];
const SIGN = Math.sign(crankPhi(1 * D2R) - PHI0) || 1;
for (let i = 0; i < N; i++) {
  const th = -TH_MAX + (2 * TH_MAX * i) / (N - 1);
  TH.push(th);
  MOT.push((SIGN * (crankPhi(th * D2R) - PHI0)) / D2R);
}
export const MOTOR_MIN = MOT[0];
export const MOTOR_MAX = MOT[N - 1];

/** Sudut bilah (derajat) untuk sudut motor dari firmware (derajat dari datar). */
export function beamFromMotor(motorDeg: number): number {
  if (!isFinite(motorDeg)) return 0;
  if (motorDeg <= MOTOR_MIN) return TH[0];
  if (motorDeg >= MOTOR_MAX) return TH[N - 1];
  let lo = 0;
  let hi = N - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (MOT[mid] <= motorDeg) lo = mid;
    else hi = mid;
  }
  const f = (motorDeg - MOT[lo]) / (MOT[hi] - MOT[lo]);
  return TH[lo] + f * (TH[hi] - TH[lo]);
}
