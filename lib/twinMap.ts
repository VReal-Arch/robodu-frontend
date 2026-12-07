import { RobotFamily } from "./types";
import { TwinSample } from "./twinSim";
import { beamFromMotor } from "./bbLinkage";

// Arti 4 angka di paket 17 byte slave, per kit. Sumber: firmware slave di
// "Firmware Slave Fix/" (lihat juga SPESIFIKASI_TRAINER_KIT.md bagian Telemetri).

export type SensorKind = "IMU" | "Encoder" | "ToF" | "Aktuator" | "Status";

export interface SensorRow {
  key: keyof Omit<TwinSample, "mode">;
  offset: number; // byte ke- di paket
  label: string;
  sensor: string;
  kind: SensorKind;
  unit: string;
  digits: number;
  /** Nilai turunan (tidak dikirim alat), dihitung dari sampel. */
  calc?: (s: TwinSample) => number;
}

export const SENSOR_MAP: Record<RobotFamily, SensorRow[]> = {
  ball_beam: [
    { key: "actual", offset: 0, label: "Posisi bola", sensor: "VL53L1X (time-of-flight)", kind: "ToF", unit: "cm", digits: 1 },
    { key: "output", offset: 4, label: "Sudut bilah", sensor: "Dihitung dari sudut motor lewat engkol", kind: "Aktuator", unit: "°", digits: 1, calc: (s) => beamFromMotor(s.output) },
    { key: "output", offset: 4, label: "Sudut motor", sensor: "Stepper NEMA17 + engkol, 0 = bilah datar (hasil kalibrasi)", kind: "Aktuator", unit: "°", digits: 1 },
  ],
  bi_rotor: [
    { key: "actual", offset: 0, label: "Sudut batang", sensor: "BNO055 fusi NDOF", kind: "IMU", unit: "°", digits: 1 },
    { key: "roll", offset: 8, label: "Euler Y mentah", sensor: "BNO055", kind: "IMU", unit: "°", digits: 1 },
    { key: "pitch", offset: 12, label: "Euler Z mentah", sensor: "BNO055", kind: "IMU", unit: "°", digits: 1 },
    { key: "output", offset: 4, label: "Selisih thrust", sensor: "2 ESC (±100 µs dari hover)", kind: "Aktuator", unit: "%", digits: 0 },
  ],
  lin_pend: [
    { key: "actual", offset: 0, label: "Sudut pendulum", sensor: "Encoder 600 PPR ×4 (0,15°/count)", kind: "Encoder", unit: "°", digits: 1 },
    { key: "roll", offset: 8, label: "Posisi kereta", sensor: "Encoder kereta 600 PPR, pulley 25,46 mm", kind: "Encoder", unit: "mm", digits: 0 },
    { key: "pitch", offset: 12, label: "Kecepatan kereta", sensor: "Turunan encoder kereta", kind: "Encoder", unit: "mm/s", digits: 0 },
    { key: "output", offset: 4, label: "Perintah motor", sensor: "BTS7960 (PWM/255)", kind: "Aktuator", unit: "%", digits: 0 },
  ],
  rot_pend: [
    { key: "actual", offset: 0, label: "Sudut pendulum", sensor: "Encoder optik 2400 count/putaran", kind: "Encoder", unit: "°", digits: 1 },
    { key: "roll", offset: 8, label: "Sudut lengan", sensor: "Encoder motor 7 PPR × gearbox", kind: "Encoder", unit: "°", digits: 1 },
    { key: "pitch", offset: 12, label: "Kecepatan lengan", sensor: "Turunan encoder lengan", kind: "Encoder", unit: "°/s", digits: 0 },
    { key: "output", offset: 4, label: "Keluaran (percepatan lengan)", sensor: "BTS7960, 100 % = 7500°/s²", kind: "Aktuator", unit: "%", digits: 0 },
  ],
  humanoid: [
    { key: "roll", offset: 8, label: "Roll badan", sensor: "IMU humanoid", kind: "IMU", unit: "°", digits: 1 },
    { key: "pitch", offset: 12, label: "Pitch badan", sensor: "IMU humanoid", kind: "IMU", unit: "°", digits: 1 },
    { key: "output", offset: 4, label: "Gait aktif", sensor: "0 idle · 1 stand · 2 balance · 3 walk", kind: "Status", unit: "", digits: 0 },
  ],
};

/** Sampel twin yang sedang tampil (diisi DigitalTwin tiap frame). */
export const twinBus: {
  id: string;
  source: "live" | "sim" | "none";
  sample: TwinSample;
  ageMs: number;
} = {
  id: "",
  source: "none",
  sample: { actual: 0, output: 0, roll: 0, pitch: 0, mode: "" },
  ageMs: Infinity,
};
