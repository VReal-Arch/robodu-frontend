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
  | "set_walk"; // humanoid: arah & kecepatan jalan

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
