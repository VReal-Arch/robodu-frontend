// Riwayat simulasi untuk grafik (10 sampel per detik, sama dengan laju telemetri
// alat), supaya grafik di halaman Kontrol & Twin tetap hidup saat memakai simulasi.
import type { TwinSample } from "@/lib/twinSim";

const N = 140;
export const simBuf = { sp: [] as number[], y: [] as number[], u: [] as number[], roll: [] as number[], pitch: [] as number[] };

const push = (a: number[], v: number) => {
  a.push(v);
  if (a.length > N) a.shift();
};

let acc = 0;
/** Dipanggil tiap frame; menyimpan sampel tiap 100 ms. */
export function recordSim(dt: number, s: TwinSample, setpoint: number) {
  acc += dt;
  if (acc < 0.1) return;
  acc = 0;
  push(simBuf.sp, setpoint);
  push(simBuf.y, s.actual);
  push(simBuf.u, s.output);
  push(simBuf.roll, s.roll);
  push(simBuf.pitch, s.pitch);
}

export function clearSim() {
  for (const k of Object.keys(simBuf) as (keyof typeof simBuf)[]) simBuf[k].length = 0;
  acc = 0;
}
