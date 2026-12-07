import type { HmTelemetry, RobotId } from "@/lib/types";
import { decodeHm, hm, type HmDecoded } from "./engine";

// Jembatan WebSocket -> engine humanoid (2026-12-07). WsProvider memanggil ini untuk
// setiap telemetri yang membawa field `hm` dan setiap pesan `log` dari server.
// Nilai terakhir per robot juga disimpan untuk tampilan lain (dashboard armada).

const latest = new Map<RobotId, { d: HmDecoded; at: number }>();

export const hmBus = {
  robotTelemetry(robotId: RobotId, t: HmTelemetry, _ts?: number) {
    if (!t || typeof t !== "object" || !Array.isArray(t.c)) return;
    const d = decodeHm(t);
    latest.set(robotId, { d, at: Date.now() });
    hm.ingestRobot(robotId, d);
  },
  robotLog(robotId: RobotId, lines: string[], dropped?: number) {
    if (!Array.isArray(lines)) return;
    hm.ingestRobotLog(
      robotId,
      lines.filter((l) => typeof l === "string"),
      dropped,
    );
  },
  latest(robotId: RobotId) {
    return latest.get(robotId) ?? null;
  },
};
