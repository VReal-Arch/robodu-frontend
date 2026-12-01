import { useStore, canControl } from "@/store/store";
import { useLab } from "@/store/lab";
import { getRobot, displayName } from "@/lib/robots";
import { notifyIfBlocked } from "@/lib/control";
import { NO_HOMING, startBlockedByHoming } from "@/lib/homing";
import { clampJoint, HumMode, partner, WalkCmd, ZERO_POSE } from "@/lib/humanoid";
import type { PID } from "@/lib/types";

// Satu pintu untuk semua tombol di halaman Kontrol & Twin. Tujuan "robot"
// mengirim perintah ke alat lewat store utama (dengan semua pengaman: E-Stop,
// koneksi, homing); tujuan "sim" hanya mengubah simulasi di browser.

const st = () => useStore.getState();
const lab = () => useLab.getState();
const toRobot = () => lab().target === "robot";

/** true kalau tombol kendali alat boleh dipakai sekarang (tanpa memunculkan pesan). */
export function robotReady(): boolean {
  return canControl(st());
}

export function setRun(on: boolean) {
  const s = st();
  const id = s.activeId;
  if (!toRobot()) {
    lab().setSimRun(on);
    return;
  }
  const ctrl = s.controls[id];
  if (on && startBlockedByHoming(s.homing[id] ?? NO_HOMING)) return;
  if (on && notifyIfBlocked()) return;
  if (ctrl.running === on) return;
  s.setRunning(id, on);
  s.addLog((on ? "Start — " : "Stop — ") + displayName(getRobot(id)));
}

/** commit = slider dilepas / angka diketik. Selama digeser hanya simulasi yang ikut. */
export function setSetpoint(v: number) {
  if (!toRobot()) {
    const r = getRobot(st().activeId);
    if (r.type === "pid") lab().setSimSp(Math.max(r.setMin, Math.min(r.setMax, v)));
    return;
  }
  if (notifyIfBlocked()) return;
  st().setSetpoint(st().activeId, v);
}

export function setGains(pid: PID) {
  if (!toRobot()) {
    lab().setSimPid(pid);
    return;
  }
  if (notifyIfBlocked()) return;
  st().setPidAll(st().activeId, pid);
}

export function resetGains() {
  const r = getRobot(st().activeId);
  if (r.type !== "pid") return;
  setGains(r.pidDef);
  if (toRobot()) st().addLog("PID kembali ke default firmware — " + displayName(r));
}

// ---------------------------------------------------------------- humanoid
/** Mode yang sedang berlaku untuk tujuan sekarang. */
export function currentHumMode(): HumMode {
  return toRobot() ? (st().controls[st().activeId].gait as HumMode) : lab().humMode;
}

export function setHumMode(m: HumMode) {
  const L = lab();
  if (!toRobot()) {
    L.setHumMode(m);
    return;
  }
  if (notifyIfBlocked()) return;
  const s = st();
  const id = s.activeId;
  // Kirim parameter mode dulu, baru gait, supaya robot langsung memakai nilai yang tampil.
  if (m === "pose") s.sendJoints(id, L.joints);
  if (m === "walk") s.sendWalk(id, L.walk);
  if (m === "balance") s.setPidAll(id, L.balance);
  s.setGait(id, m);
  s.addLog("Mode humanoid: " + m + " — " + displayName(getRobot(id)));
}

// Aliran sudut ke alat dibatasi 10x per detik; perubahan terakhir selalu terkirim.
let jLast = 0;
let jTimer: ReturnType<typeof setTimeout> | null = null;
function streamJoints() {
  if (!toRobot() || st().controls[st().activeId].gait !== "pose" || !robotReady()) return;
  const send = () => {
    jLast = Date.now();
    jTimer = null;
    if (robotReady()) st().sendJoints(st().activeId, lab().joints);
  };
  const wait = 100 - (Date.now() - jLast);
  if (wait <= 0) send();
  else if (!jTimer) jTimer = setTimeout(send, wait);
}

export function setJoint(ch: number, value: number) {
  const L = lab();
  const j = L.joints.slice();
  j[ch - 1] = clampJoint(ch, value);
  const p = partner(ch);
  if (L.mirror && p) j[p - 1] = clampJoint(p, value);
  L.setJoints(j);
  streamJoints();
}

export function applyPose(joints: number[]) {
  lab().setJoints(joints.map((v, i) => clampJoint(i + 1, v)));
  streamJoints();
}

export function resetPart(chs: number[]) {
  const j = lab().joints.slice();
  for (const ch of chs) j[ch - 1] = 0;
  lab().setJoints(j);
  streamJoints();
}

export function resetAllJoints() {
  applyPose(ZERO_POSE());
}

export function setWalk(w: WalkCmd) {
  lab().setWalk(w);
  if (toRobot() && st().controls[st().activeId].gait === "walk" && robotReady()) st().sendWalk(st().activeId, w);
}

export function setBalance(p: PID) {
  lab().setBalance(p);
  if (toRobot() && robotReady()) st().setPidAll(st().activeId, p);
}
