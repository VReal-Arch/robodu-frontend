import type { RobotId, TelemetryMsg } from "@/lib/types";
import { ROBOTS, displayName, getRobot } from "@/lib/robots";
import { toast } from "@/store/toast";

// Pemantau sambungan alat (2026-12-07). Dari telemetri Master Board ditentukan
// kapan sebuah trainer kit / robot BENAR-BENAR tersambung:
//   - master firmware baru mengirim field `link` (slave terdengar lewat ESP-NOW)
//   - master lama: state !== "fault" dipakai sebagai gantinya
// Naik harus stabil >= UP_STABLE_MS supaya kedipan sesaat tidak memicu toast.
// Beberapa kit yang tersambung hampir bersamaan digabung menjadi satu toast.

const UP_STABLE_MS = 1000;
const RX_STALE_MS = 4000;     // tidak ada paket sama sekali selama ini -> putus
const LINK_LOST_MS = 3000;    // paket datang tapi link false selama ini -> putus
const BATCH_MS = 700;

interface Track {
  up: boolean;
  candSince: number | null;
  lastRx: number;
  lastLink: number;
}

const tracks = new Map<RobotId, Track>();
let pendingUp: RobotId[] = [];
let pendingDown: RobotId[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;
/** Robot yang tersambung lewat USB (Web Serial), di luar Master Board. */
const usb = new Set<RobotId>();

function track(id: RobotId): Track {
  let t = tracks.get(id);
  if (!t) {
    t = { up: false, candSince: null, lastRx: 0, lastLink: 0 };
    tracks.set(id, t);
  }
  return t;
}

export function linkOf(m: TelemetryMsg): boolean {
  return typeof m.link === "boolean" ? m.link : m.state !== "fault";
}

export function onTelemetry(m: TelemetryMsg) {
  if (!ROBOTS.some((r) => r.id === m.robotId)) return;
  const t = track(m.robotId);
  const now = Date.now();
  t.lastRx = now;
  if (linkOf(m)) t.lastLink = now;
}

/** Backend menyatakan robot offline (watchdog). */
export function onOffline(id: RobotId) {
  const t = tracks.get(id);
  if (t) t.lastRx = 0;
}

/** Apakah kit ini sedang dianggap tersambung (untuk UI lain). */
export function isLinked(id: RobotId): boolean {
  return !!tracks.get(id)?.up || usb.has(id);
}

export function tick(now = Date.now()) {
  for (const [id, t] of tracks) {
    const live = now - t.lastRx < RX_STALE_MS && now - t.lastLink < LINK_LOST_MS;
    if (!t.up) {
      if (live && now - t.lastLink < 600) {
        if (t.candSince === null) t.candSince = now;
        else if (now - t.candSince >= UP_STABLE_MS) {
          t.up = true;
          t.candSince = null;
          queue("up", id);
        }
      } else {
        t.candSince = null;
      }
    } else if (!live) {
      t.up = false;
      queue("down", id);
    }
  }
}

function queue(kind: "up" | "down", id: RobotId) {
  if (kind === "up") {
    pendingDown = pendingDown.filter((x) => x !== id);
    pendingUp.push(id);
  } else {
    pendingUp = pendingUp.filter((x) => x !== id);
    pendingDown.push(id);
  }
  if (!batchTimer) batchTimer = setTimeout(flush, BATCH_MS);
}

function names(ids: RobotId[]) {
  const list = ids.map((id) => displayName(getRobot(id)));
  return list.length <= 3 ? list.join(", ") : `${list.slice(0, 3).join(", ")} +${list.length - 3} lainnya`;
}

function flush() {
  batchTimer = null;
  const up = pendingUp;
  const down = pendingDown;
  pendingUp = [];
  pendingDown = [];
  const isHum = (id: RobotId) => getRobot(id).type === "humanoid";
  const upKit = up.filter((id) => !isHum(id));
  const upHum = up.filter(isHum);
  const downKit = down.filter((id) => !isHum(id));
  const downHum = down.filter(isHum);
  if (upKit.length) toast({ kind: "ok", title: "Trainer kit tersambung", body: names(upKit), key: "up-kit" });
  if (upHum.length) toast({ kind: "ok", title: "Robot tersambung", body: names(upHum), key: "up-hum" });
  if (downKit.length) toast({ kind: "warn", title: "Trainer kit terputus", body: names(downKit), key: "down-kit", ttl: 7000 });
  if (downHum.length) toast({ kind: "warn", title: "Robot terputus", body: names(downHum), key: "down-hum", ttl: 7000 });
}

/** Humanoid tersambung / terputus lewat kabel USB (Web Serial). */
export function setUsbLink(id: RobotId, on: boolean) {
  if (on === usb.has(id)) return;
  if (on) usb.add(id);
  else usb.delete(id);
  const name = displayName(getRobot(id)) + " · USB";
  if (on) toast({ kind: "ok", title: "Robot tersambung", body: name, key: "usb-" + id });
  else toast({ kind: "warn", title: "Robot terputus", body: name, key: "usb-" + id, ttl: 7000 });
}
