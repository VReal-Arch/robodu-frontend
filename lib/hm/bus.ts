import type { HmTelemetry, RobotId } from "@/lib/types";
import { decodeHm, hm, type HmDecoded } from "./engine";

// Jembatan WebSocket -> engine humanoid (2026-12-07). WsProvider memanggil ini untuk
// setiap telemetri yang membawa field `hm` dan setiap pesan `log` dari server.
// Nilai terakhir per robot juga disimpan untuk tampilan lain (dashboard armada).

const latest = new Map<RobotId, { d: HmDecoded; at: number }>();
/** Telemetri apa pun dari Master Board untuk robot ini (dengan atau tanpa `hm`). */
const seen = new Map<RobotId, { at: number; link?: boolean; hasHm: boolean }>();

/** Kenapa model aktual belum bergerak: bagian rantai web → master → ESP-NOW → humanoid yang putus. */
export type HmWaitWhy = "" | "master" | "master_lama" | "slave" | "slave_lama";

export const hmBus = {
  robotTelemetry(robotId: RobotId, t: HmTelemetry, _ts?: number) {
    if (!t || typeof t !== "object" || !Array.isArray(t.c)) return;
    const d = decodeHm(t);
    latest.set(robotId, { d, at: Date.now() });
    hm.ingestRobot(robotId, d);
  },
  /** Dipanggil untuk SETIAP telemetri robot, supaya bisa dibedakan master lama / slave belum terdengar. */
  noteTelemetry(robotId: RobotId, t: { link?: boolean; hm?: unknown }) {
    seen.set(robotId, { at: Date.now(), link: typeof t.link === "boolean" ? t.link : undefined, hasHm: !!t.hm });
  },
  /** Diagnosis rantai untuk layar "Menunggu telemetri". */
  waitWhy(robotId: RobotId | null): HmWaitWhy {
    if (!robotId) return "master";
    const s = seen.get(robotId);
    if (!s || Date.now() - s.at > 3000) return "master"; // master tidak mengirim apa-apa
    if (s.hasHm) return "";
    if (s.link === undefined) return "master_lama"; // firmware master sebelum 7 Des 2026
    if (!s.link) return "slave"; // master baru, slave humanoid belum terdengar lewat ESP-NOW
    return "slave_lama"; // slave terdengar tapi tidak mengirim EN_HMTEL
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
