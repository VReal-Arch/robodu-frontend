import { ControlState, HumanoidRobotConfig, PidRobotConfig, RobotConfig, RobotFamily, RobotId } from "./types";

/** How many physical units exist per robot type. Change this if the count changes. */
export const UNITS_PER_TYPE = 3;

// ---- Base config per robot TYPE (one entry per family) ----
type PidType = Omit<PidRobotConfig, "id" | "unit">;
type HumType = Omit<HumanoidRobotConfig, "id" | "unit">;
type TypeConfig = PidType | HumType;

const TYPES: TypeConfig[] = [
  {
    family: "ball_beam", name: "Ball & Beam", icon: "⚪", type: "pid",
    // Firmware & backend: posisi 0 = tengah bilah, setpoint -12..12 (pusat bola
    // tidak bisa sampai ujung). Web menampilkannya 0–27 cm dari ujung sensor.
    yVar: "Posisi bola", yUnit: "cm", yMin: -13.5, yMax: 13.5, yShift: 13.5, setMin: -12, setMax: 12, setStep: 1,
    uVar: "Sudut motor", uUnit: "°", uMax: 22,
    plant: { unstable: 0, ctrl: 1.6, damp: 0.35, vMax: 70, iMax: 40 },
    pidDef: { kp: 1.4, ki: 0.01, kd: 0.75 }, pidMax: { kp: 30, ki: 5, kd: 15 }, dist: 7,
  },
  {
    family: "bi_rotor", name: "Bi-Rotor", icon: "🚁", type: "pid",
    yVar: "Sudut batang", yUnit: "°", yMin: -40, yMax: 40, setMin: -30, setMax: 30, setStep: 2,
    uVar: "Selisih thrust", uUnit: "%", uMax: 100,
    plant: { unstable: 0, ctrl: 0.9, damp: 0.85, vMax: 130, iMax: 60 },
    pidDef: { kp: 0.6, ki: 0, kd: 0.4 }, pidMax: { kp: 25, ki: 8, kd: 12 }, dist: 16,
  },
  {
    family: "lin_pend", name: "Linear Inverted Pendulum", icon: "📏", type: "pid",
    yVar: "Sudut pendulum", yUnit: "°", yMin: -25, yMax: 25, setMin: -10, setMax: 10, setStep: 1,
    uVar: "Perintah motor", uUnit: "%", uMax: 100,
    plant: { unstable: 9, ctrl: 1.2, damp: 0.25, vMax: 220, iMax: 30 },
    pidDef: { kp: 15, ki: 0, kd: 1.5 }, pidMax: { kp: 40, ki: 5, kd: 12 }, dist: 10,
  },
  {
    family: "rot_pend", name: "Rotary Inverted Pendulum", icon: "🔄", type: "pid",
    yVar: "Sudut pendulum", yUnit: "°", yMin: -25, yMax: 25, setMin: -8, setMax: 8, setStep: 1,
    uVar: "Percepatan lengan", uUnit: "%", uMax: 100,
    plant: { unstable: 11, ctrl: 1.3, damp: 0.22, vMax: 240, iMax: 30 },
    pidDef: { kp: 10, ki: 0, kd: 0.4 }, pidMax: { kp: 45, ki: 5, kd: 14 }, dist: 9,
  },
  { family: "humanoid", name: "Humanoid", icon: "🤖", type: "humanoid" },
];

/** All robot families, for grouped UI. */
export const FAMILIES: { family: RobotFamily; name: string; icon: string }[] = TYPES.map((t) => ({
  family: t.family,
  name: t.name,
  icon: t.icon,
}));

// ---- Expand each type into UNITS_PER_TYPE physical robots ----
export const ROBOTS: RobotConfig[] = TYPES.flatMap((t) =>
  Array.from({ length: UNITS_PER_TYPE }, (_, i) => ({
    ...t,
    unit: i + 1,
    id: `${t.family}_${i + 1}`,
  })) as RobotConfig[]
);

export function getRobot(id: RobotId): RobotConfig {
  return ROBOTS.find((r) => r.id === id) ?? ROBOTS[0];
}

export function isPid(r: RobotConfig): r is PidRobotConfig {
  return r.type === "pid";
}

/** Nilai alat -> angka yang ditampilkan (Ball & Beam: 0–27 cm dari ujung sensor). */
export function shownY(r: RobotConfig, v: number): number {
  return r.type === "pid" && r.yShift ? v + r.yShift : v;
}

/** Kebalikan shownY: angka yang digeser/diketik pengguna -> nilai untuk alat. */
export function deviceY(r: RobotConfig, v: number): number {
  return r.type === "pid" && r.yShift ? v - r.yShift : v;
}

/** "Humanoid Platform · Unit 2" */
export function displayName(r: RobotConfig): string {
  return `${r.name} · Unit ${r.unit}`;
}

/** Robots grouped by family, for grouped selectors. */
export function robotsByFamily(): { family: RobotFamily; name: string; icon: string; units: RobotConfig[] }[] {
  return FAMILIES.map((f) => ({
    ...f,
    units: ROBOTS.filter((r) => r.family === f.family),
  }));
}

/** Initial control state for every robot (starts offline; connect via Settings). */
export function initialControls(): Record<RobotId, ControlState> {
  const out: Record<RobotId, ControlState> = {};
  for (const r of ROBOTS) {
    out[r.id] = {
      connected: false,
      running: false,
      gait: "idle",
      setpoint: 0,
      pid: r.type === "pid" ? { ...r.pidDef } : { kp: 0, ki: 0, kd: 0 },
    };
  }
  return out;
}
