import type { HmFrame } from "./urdf";

// Hasil satu frame tampilan 3D, dibagikan ke widget lain (osiloskop roll, HUD)
// tanpa menghitung FK dua kali.
export interface FrameInfo {
  frame: HmFrame;
  /** IMU: robot asli (Alat / USB) atau slider dorongan (Simulasi), derajat */
  imuP: number;
  imuR: number;
  imuY: number;
  imuQ: [number, number, number, number];
}

const fns = new Set<(f: FrameInfo) => void>();
export function onFrame(fn: (f: FrameInfo) => void) {
  fns.add(fn);
  return () => {
    fns.delete(fn);
  };
}
export function emitFrame(f: FrameInfo) {
  for (const fn of fns) fn(f);
}
