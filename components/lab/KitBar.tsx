"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/store/store";
import { robotsByFamily, getRobot, displayName } from "@/lib/robots";
import { engine } from "@/lib/engine";
import type { RobotFamily, RobotId } from "@/lib/types";
import KitIcon from "@/components/KitIcon";
import Icon from "@/components/Icon";

// Pemilih kit + unit dengan status langsung, dan kendali alat di satu baris.
// Menggantikan dropdown robot dan langkah "Connect" di halaman Settings.

export type UnitState = "live" | "claimed" | "off";

export function unitState(id: RobotId): UnitState {
  if (engine.ageMs(id) < 1500) return "live";
  return useStore.getState().controls[id]?.connected ? "claimed" : "off";
}

export const UNIT_TEXT: Record<UnitState, string> = {
  live: "mengirim data",
  claimed: "dikendalikan, belum ada data",
  off: "tidak ada data",
};

/** Render ulang tiap detik supaya titik status ikut umur paket. */
export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((n) => (n + 1) % 1e6), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export default function KitBar({ compact = false }: { compact?: boolean }) {
  useTick();
  const activeId = useStore((s) => s.activeId);
  const selectRobot = useStore((s) => s.selectRobot);
  const controls = useStore((s) => s.controls);
  const setConnected = useStore((s) => s.setConnected);
  const active = getRobot(activeId);
  const groups = robotsByFamily();
  const fam = active.family;
  const claimed = controls[activeId].connected;
  const st = unitState(activeId);

  const pickFamily = (f: RobotFamily) => {
    if (f === fam) return;
    const units = groups.find((g) => g.family === f)!.units;
    // unit yang sedang mengirim data didahulukan
    const live = units.find((u) => unitState(u.id) === "live");
    selectRobot((live ?? units.find((u) => u.unit === active.unit) ?? units[0]).id);
  };

  return (
    <div className={"kitbar" + (compact ? " kitbar-compact" : "")}>
      <div className="kit-tabs" role="tablist" aria-label="Pilih kit">
        {groups.map((g) => {
          const nLive = g.units.filter((u) => unitState(u.id) === "live").length;
          return (
            <button
              key={g.family}
              role="tab"
              aria-selected={g.family === fam}
              className={"kit-tab" + (g.family === fam ? " on" : "")}
              onClick={() => pickFamily(g.family)}
            >
              <KitIcon family={g.family} />
              <span className="kit-tab-name">{g.name}</span>
              {nLive > 0 && <span className="kit-tab-live" title={`${nLive} unit mengirim data`}>{nLive}</span>}
            </button>
          );
        })}
      </div>

      <div className="unit-row">
        <div className="unit-pills" role="radiogroup" aria-label="Pilih unit">
          {groups.find((g) => g.family === fam)!.units.map((u) => {
            const s = unitState(u.id);
            return (
              <button
                key={u.id}
                role="radio"
                aria-checked={u.id === activeId}
                className={"unit-pill" + (u.id === activeId ? " on" : "")}
                title={`Unit ${u.unit}: ${UNIT_TEXT[s]}`}
                onClick={() => selectRobot(u.id)}
              >
                <i className={"dot dot-" + s} /> Unit {u.unit}
              </button>
            );
          })}
        </div>
        {!compact && (
          <div className="claim">
            <span className="claim-text">
              <i className={"dot dot-" + st} />
              <b>{displayName(active)}</b> · {UNIT_TEXT[st]}
            </span>
            {claimed ? (
              <button className="btn btn-sm btn-quiet" onClick={() => setConnected(activeId, false)} title="Berhenti mengendalikan unit ini dari browser ini">
                <Icon name="link" size={14} /> Lepas kendali
              </button>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => setConnected(activeId, true)}>
                <Icon name="plug" size={14} /> Ambil kendali
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
