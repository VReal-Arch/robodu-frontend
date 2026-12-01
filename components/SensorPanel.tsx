"use client";

import { useStore } from "@/store/store";
import { getRobot } from "@/lib/robots";
import { fmt } from "@/lib/format";
import { SENSOR_MAP, twinBus } from "@/lib/twinMap";
import LiveValue from "@/components/LiveValue";

/**
 * Nilai IMU dan encoder dari trainer kit (isi paket 17 byte slave), lengkap
 * dengan sensor asalnya. Saat alat belum tersambung, angka yang tampil adalah
 * nilai simulasi digital twin dan diberi tanda.
 */
export default function SensorPanel() {
  const activeId = useStore((s) => s.activeId);
  const robot = getRobot(activeId);
  const rows = SENSOR_MAP[robot.family];

  return (
    <div className="card">
      <div className="card-title">
        <span>Nilai Sensor IMU &amp; Encoder</span>
        <LiveValue
          className="chip chip-sm chip-teal"
          get={() => (twinBus.id !== activeId ? "—" : twinBus.source === "live" ? "dari alat" : "simulasi")}
        />
      </div>
      <div className="sensor-table" role="table">
        <div className="sensor-row sensor-head" role="row">
          <span>Besaran</span>
          <span className="sensor-src">Sensor</span>
          <span className="num">Nilai</span>
        </div>
        {rows.map((r) => (
          <div className="sensor-row" role="row" key={r.key}>
            <span>
              <b>{r.label}</b>
              <small>
                {r.kind} · byte {r.offset}
              </small>
            </span>
            <span className="sensor-src">{r.sensor}</span>
            <LiveValue
              className="num sensor-val"
              get={() => {
                if (twinBus.id !== activeId) return "—";
                const v = twinBus.sample[r.key];
                return fmt(v, r.digits) + (r.unit ? " " + r.unit : "");
              }}
            />
          </div>
        ))}
      </div>
      <p className="twin-note">
        Byte 16 paket berisi status (jalan, fault, homing). Angka di atas sama dengan yang dikirim slave ke Master Board
        lewat ESP-NOW tiap 100 ms.
      </p>
    </div>
  );
}
