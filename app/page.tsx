"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useStore } from "@/store/store";
import { ROBOTS, robotsByFamily, shownY } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { fmt } from "@/lib/format";
import { GAIT_CODES, MODE_INFO } from "@/lib/humanoid";
import ActivityLog from "@/components/ActivityLog";
import PartnerLogos from "@/components/PartnerLogos";
import KitIcon from "@/components/KitIcon";
import Icon from "@/components/Icon";
import { unitState, useTick, UNIT_TEXT } from "@/components/lab/KitBar";
import type { RobotConfig } from "@/lib/types";

// Dashboard = papan armada: 15 unit sekaligus, siapa yang mengirim data, sedang
// apa, dan nilai utamanya. Klik unit untuk membukanya di Kontrol & Twin.

const STATE_LABEL: Record<string, string> = {
  balancing: "Berjalan",
  idle: "Diam",
  fault: "Fault",
  homing: "Homing",
};

function unitLine(r: RobotConfig) {
  const st = unitState(r.id);
  if (st !== "live") return { state: st === "claimed" ? "Menunggu data" : "—", value: "", hz: "" };
  const t = engine.telemetry(r.id);
  const rx = engine.rxInfo(r.id);
  if (r.type === "pid") {
    return {
      state: STATE_LABEL[rx?.state ?? ""] ?? rx?.state ?? "",
      value: `${fmt(shownY(r, t.actual), 1)} ${r.yUnit}`,
      hz: `${fmt(rx?.hz ?? 0, 0)} Hz`,
    };
  }
  const g = GAIT_CODES[Math.max(0, Math.min(4, Math.round(t.output)))];
  return { state: MODE_INFO[g]?.label ?? g, value: `roll ${fmt(t.roll, 1)}°`, hz: `${fmt(rx?.hz ?? 0, 0)} Hz` };
}

export default function DashboardPage() {
  useTick(500);
  const router = useRouter();
  const wsConnected = useStore((s) => s.wsConnected);
  const brokerConnected = useStore((s) => s.brokerConnected);
  const estop = useStore((s) => s.estop);
  const selectRobot = useStore((s) => s.selectRobot);
  const resetEstop = useStore((s) => s.resetEstop);
  const live = ROBOTS.filter((r) => unitState(r.id) === "live").length;
  const claimed = ROBOTS.filter((r) => useStore.getState().controls[r.id].connected).length;

  const open = (id: string) => {
    selectRobot(id);
    router.push("/control");
  };

  return (
    <div className="dash">
      <div className="sys-row">
        <div className={"sys " + (wsConnected ? "ok" : "bad")}>
          <Icon name="server" size={18} />
          <div><b>Server</b><span>{wsConnected ? "tersambung" : "terputus, mencoba lagi"}</span></div>
        </div>
        <div className={"sys " + (wsConnected && brokerConnected ? "ok" : "bad")}>
          <Icon name="link" size={18} />
          <div><b>Broker MQTT</b><span>{wsConnected && brokerConnected ? "tersambung" : "tidak tersambung"}</span></div>
        </div>
        <div className={"sys " + (live ? "ok" : "")}>
          <Icon name="signal" size={18} />
          <div><b>{live} / {ROBOTS.length} unit</b><span>mengirim data · {claimed} dikendalikan</span></div>
        </div>
        <div className={"sys " + (estop ? "bad" : "ok")}>
          <Icon name="stop" size={18} />
          <div><b>E-Stop</b><span>{estop ? "aktif" : "tidak aktif"}</span></div>
          {estop && <button className="btn btn-xs btn-danger" onClick={resetEstop}>Reset</button>}
        </div>
      </div>

      <div className="fleet">
        {robotsByFamily().map((g) => (
          <section className="fleet-kit" key={g.family}>
            <header>
              <KitIcon family={g.family} size={26} />
              <h2>{g.name}</h2>
              <Link href="/control" className="fleet-open" onClick={() => selectRobot(g.units[0].id)} aria-label={"Buka " + g.name}>
                <Icon name="walk" size={16} />
              </Link>
            </header>
            <ul>
              {g.units.map((u) => {
                const st = unitState(u.id);
                const l = unitLine(u);
                return (
                  <li key={u.id}>
                    <button className="fleet-unit" onClick={() => open(u.id)} title={`Unit ${u.unit}: ${UNIT_TEXT[st]}`}>
                      <i className={"dot dot-" + st} />
                      <span className="fu-name">Unit {u.unit}</span>
                      <span className="fu-state">{l.state}</span>
                      <span className="fu-val">{l.value}</span>
                      <span className="fu-hz">{l.hz}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <div className="dash-bottom">
        <section className="panel">
          <header className="panel-h"><h2>Aktivitas</h2></header>
          <ActivityLog max={6} />
          {!useStore.getState().logs.length && <p className="panel-note">Belum ada aktivitas di sesi ini.</p>}
        </section>
        <section className="panel">
          <header className="panel-h"><h2>Mulai dari sini</h2></header>
          <div className="quick">
            <Link href="/control" className="quick-link">
              <Icon name="sliders" size={18} />
              <span><b>Kontrol &amp; Twin</b><small>Twin 3D, grafik, setpoint, gain, humanoid</small></span>
            </Link>
            <Link href="/control?sim=run" className="quick-link">
              <Icon name="pulse" size={18} />
              <span><b>Coba simulasi</b><small>Tanpa alat, langsung di browser</small></span>
            </Link>
            <Link href="/panduan" className="quick-link">
              <Icon name="info" size={18} />
              <span><b>Panduan</b><small>Koneksi kit dan cara pakai</small></span>
            </Link>
          </div>
        </section>
      </div>

      <PartnerLogos />
    </div>
  );
}
