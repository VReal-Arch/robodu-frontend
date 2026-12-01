import { create } from "zustand";
import type { PID } from "@/lib/types";
import {
  BALANCE_DEFAULT, HumMode, PartKey, WALK_DEFAULT, WalkCmd, ZERO_POSE,
} from "@/lib/humanoid";

// Keadaan halaman Kontrol & Twin yang tidak perlu diketahui server:
// tujuan perintah (alat atau simulasi), tampilan, parameter simulasi, dan
// isian kendali humanoid. Perintah ke alat tetap lewat store utama.

export type Target = "robot" | "sim";
export type View = "3d" | "2d";
const VIEW_KEY = "robodu.twinView";

interface LabState {
  target: Target;
  view: View;
  // simulasi kit PID
  simRun: boolean;
  simSp: number;
  simPid: PID;
  kickSeq: number;
  resetSeq: number;
  // humanoid
  humMode: HumMode; // mode yang dipakai simulasi (alat: controls.gait)
  joints: number[];
  mirror: boolean;
  part: PartKey;
  walk: WalkCmd;
  balance: PID;

  setTarget: (t: Target) => void;
  setView: (v: View) => void;
  initView: () => void;
  setSimRun: (v: boolean) => void;
  setSimSp: (v: number) => void;
  setSimPid: (p: PID) => void;
  kick: () => void;
  resetSim: () => void;
  setHumMode: (m: HumMode) => void;
  setJoints: (j: number[]) => void;
  setMirror: (v: boolean) => void;
  setPart: (p: PartKey) => void;
  setWalk: (w: WalkCmd) => void;
  setBalance: (p: PID) => void;
  /** Dipanggil saat unit berganti. */
  resetFor: (opts: { target: Target; pid: PID }) => void;
}

export const useLab = create<LabState>((set) => ({
  target: "sim",
  view: "3d",
  simRun: false,
  simSp: 0,
  simPid: { kp: 0, ki: 0, kd: 0 },
  kickSeq: 0,
  resetSeq: 0,
  humMode: "idle",
  joints: ZERO_POSE(),
  mirror: true,
  part: "pinggul",
  walk: { ...WALK_DEFAULT },
  balance: { ...BALANCE_DEFAULT },

  setTarget: (t) => set({ target: t }),
  setView: (v) => {
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
    set({ view: v });
  },
  initView: () => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "2d" || v === "3d") set({ view: v });
    } catch {}
  },
  setSimRun: (v) => set({ simRun: v }),
  setSimSp: (v) => set({ simSp: v }),
  setSimPid: (p) => set({ simPid: { ...p } }),
  kick: () => set((s) => ({ kickSeq: s.kickSeq + 1 })),
  resetSim: () => set((s) => ({ resetSeq: s.resetSeq + 1, simRun: false })),
  setHumMode: (m) => set({ humMode: m }),
  setJoints: (j) => set({ joints: j }),
  setMirror: (v) => set({ mirror: v }),
  setPart: (p) => set({ part: p }),
  setWalk: (w) => set({ walk: { ...w } }),
  setBalance: (p) => set({ balance: { ...p } }),
  resetFor: ({ target, pid }) =>
    set((s) => ({
      target,
      simRun: false,
      simSp: 0,
      simPid: { ...pid },
      resetSeq: s.resetSeq + 1,
      humMode: "idle",
      walk: { ...WALK_DEFAULT },
    })),
}));
