export type RobotId = string;
export type RobotFamily = "ball_beam" | "bi_rotor" | "lin_pend" | "rot_pend" | "humanoid";
/** "pose" = humanoid menahan sudut sendi dari set_joints (mode Manual, 2026-12-01). */
export type Gait = "idle" | "stand" | "balance" | "walk" | "pose";
export type InputMode = "mouse" | "keypad" | "analog";
export type ChartMode = "combined" | "separated";
export type Theme = "light" | "dark";

export interface PID {
  kp: number;
  ki: number;
  kd: number;
}

export interface Plant {
  unstable: number;
  ctrl: number;
  damp: number;
  vMax: number;
  iMax: number;
}

export interface PidRobotConfig {
  id: RobotId;
  family: RobotFamily;
  unit: number;
  name: string;
  icon: string;
  type: "pid";
  yVar: string;
  yUnit: string;
  yMin: number;
  yMax: number;
  /** Geser tampilan: angka yang dilihat pengguna = nilai alat + yShift. Alat,
   *  backend & simulasi tetap memakai nilai asli (Ball & Beam: 0 = tengah bilah). */
  yShift?: number;
  setMin: number;
  setMax: number;
  setStep: number;
  uVar: string;
  uUnit: string;
  uMax: number;
  plant: Plant;
  pidDef: PID;
  pidMax: PID;
  dist: number;
}

export interface HumanoidRobotConfig {
  id: RobotId;
  family: RobotFamily;
  unit: number;
  name: string;
  icon: string;
  type: "humanoid";
}

export type RobotConfig = PidRobotConfig | HumanoidRobotConfig;

/** Homing status of one robot, derived from its telemetry. */
export interface HomingInfo {
  needed: boolean; // this kit must be homed before it can start
  homed: boolean; // zero position is valid
  active: boolean; // homing is running right now
  failed: boolean; // the last homing attempt failed / timed out
}

/** Desired / control state (set by user, read by the simulation/WS layer). */
export interface ControlState {
  connected: boolean;
  running: boolean;
  gait: Gait;
  setpoint: number;
  pid: PID;
}

export interface Preset {
  id: string;
  name: string;
  robotId: RobotId;
  pid: PID;
  createdAt: number;
}

export interface LogEntry {
  text: string;
  time: string;
  active: boolean;
}

export type ModalStyle = "primary" | "outline" | "danger" | "ghost";

export interface ModalAction {
  label: string;
  style?: ModalStyle;
  onClick?: () => void;
}

export interface ModalSpec {
  id: number;
  icon?: string;
  title: string;
  body?: string;
  actions?: ModalAction[];
}

// ---- WebSocket message contract (shared with backend) ----
export type CommandAction =
  | "set_setpoint" | "set_pid" | "start" | "stop" | "estop" | "set_gait" | "homing"
  | "set_joints" // humanoid: 13 sudut sendi, kanal 1..13
  | "set_walk" // humanoid: arah & kecepatan jalan
  | "hm_cmd"; // humanoid robto_v3 (2026-12-07): satu baris perintah teks, mis. "walk_rl", "kp_r 2.4"

export interface TelemetryMsg {
  type: "telemetry";
  robotId: RobotId;
  ts: number;
  setpoint: number;
  actual: number;
  error: number;
  output: number;
  pid: PID;
  imu?: { roll: number; pitch: number };
  state: "balancing" | "idle" | "fault" | "homing";
  health?: { sensor: boolean; motor: boolean };
  /** Only sent by kits that must be homed before start (e.g. rot_pend). */
  homed?: boolean;
  homingFailed?: boolean;
  /** 2026-12-07: slave alat terdengar oleh Master Board (ESP-NOW). Master lama tidak mengirim. */
  link?: boolean;
  /** 2026-12-07: telemetri lengkap humanoid robto_v3 (angka bulat berskala, lihat HmTelemetry). */
  hm?: HmTelemetry;
}

/**
 * Telemetri humanoid dari Master Board (struct en_hmtel di firmware).
 * c x0,1 deg; a x0,01 deg; r x0,1 deg/s; q x1e-4; p/l/k x0,1 mm.
 */
export interface HmTelemetry {
  v: number;
  m: number; // mode: 0 idle, 1 walk, 2 walk_rl, 3 march, 4 balance, 5 balance_cp, 6 imu_stream
  f: number; // bit: 1 imu ok, 2 imu sim, 4 imu_wait, 8 autostep, 16 backlash, 32 sibuk, 64 usb, 128 jatuh
  w: number; // progres IMU konstan 0..100, 255 = tidak menunggu
  n: number; // siklus
  c: number[];
  a: number[];
  r: number[];
  q: number[];
  p: number[];
  l: number[];
  k: number[];
}

/** 2026-12-07: baris keluaran Serial robot (humanoid), lewat robodu/<id>/log. */
export interface LogMsg {
  type: "log";
  robotId: RobotId;
  ts: number;
  lines: string[];
  dropped?: number;
}

export interface CommandMsg {
  type: "command";
  robotId: RobotId;
  source: "web" | "keypad" | "analog";
  action: CommandAction;
  payload?: {
    setpoint?: number;
    kp?: number;
    ki?: number;
    kd?: number;
    gait?: Gait;
    joints?: number[];
    walk?: { vx: number; vy: number; wz: number; speed: number; step: number };
    /** hm_cmd: satu baris perintah robto_v3 (sama dengan Serial Monitor). */
    line?: string;
  };
}

export interface PublicRobotState {
  robotId: RobotId;
  connected: boolean;
  running: boolean;
  gait: Gait;
  setpoint: number;
  pid: PID;
}

export type ServerMsg =
  | TelemetryMsg
  | LogMsg
  | { type: "state"; robots: Record<string, PublicRobotState> }
  | { type: "status"; robotId: RobotId; connected: boolean }
  | { type: "estop"; active: boolean }
  | { type: "pong"; ts: number; echo?: number }
  | { type: "broker"; connected: boolean }
  | HelloAckMsg;

/** Balasan handshake dari backend (2026-11-24). Backend lama tidak mengirimnya. */
export interface HelloAckMsg {
  type: "hello_ack";
  server: string;
  version: string;
  ts: number;
  echo?: number;
  broker: boolean;
  robotsOnline: number;
  robotsTotal: number;
  watchdogMs: number;
  /** Detik sejak proses backend start (backend 2026-12-02). */
  uptimeS?: number;
  startedAt?: string;
}

/** Langkah handshake web <-> server <-> broker <-> master board <-> kit. */
export interface HandshakeInfo {
  wsOpenAt: number; // 0 = belum
  helloAt: number;
  ack: HelloAckMsg | null;
  ackAt: number;
  snapshotAt: number;
  rttMs: number | null;
}
