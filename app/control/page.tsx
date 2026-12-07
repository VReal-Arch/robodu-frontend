"use client";

import { useEffect } from "react";
import { useStore, canControl } from "@/store/store";
import { useLab } from "@/store/lab";
import { ROBOTS, getRobot, displayName } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { BALANCE_DEFAULT } from "@/lib/humanoid";
import KitBar from "@/components/lab/KitBar";
import Instrument from "@/components/lab/Instrument";
import PidPanel from "@/components/lab/PidPanel";
import HumanoidPanel from "@/components/lab/HumanoidPanel";
import HumanoidLab from "@/components/hm/HumanoidLab";
import Icon from "@/components/Icon";

// Kontrol & Twin (gabungan Control & Tuning + Digital Twin, 2026-12-01).
// Kiri: twin 3D/2D, angka utama, grafik, tombol jalan. Kanan: setpoint & gain
// (kit PID) atau mode & sendi (humanoid). Tujuan perintah dipilih di panel twin:
// Alat (perintah dikirim) atau Simulasi (hanya di browser).
export default function ControlPage() {
  const activeId = useStore((s) => s.activeId);
  const robot = getRobot(activeId);

  // link lama /twin?robot=... dan /control?robot=...&sim=run tetap jalan
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const id = q.get("robot");
    if (id && ROBOTS.some((r) => r.id === id)) useStore.getState().selectRobot(id);
    useLab.getState().initView();
  }, []);

  // unit berganti -> tujuan awal: Alat kalau unit dikendalikan / mengirim data, selain itu Simulasi
  useEffect(() => {
    const s = useStore.getState();
    const r = getRobot(activeId);
    const q = new URLSearchParams(window.location.search);
    const wantSim = q.get("sim") === "run";
    const robotFirst = !wantSim && (s.controls[activeId].connected || engine.ageMs(activeId) < 1500);
    useLab.getState().resetFor({
      target: robotFirst ? "robot" : "sim",
      pid: r.type === "pid" ? r.pidDef : BALANCE_DEFAULT,
    });
    if (wantSim) {
      const g = q.get("gait");
      if (r.type === "pid") useLab.getState().setSimRun(true);
      else useLab.getState().setHumMode(g === "stand" || g === "balance" || g === "pose" ? g : "walk");
    }
  }, [activeId]);

  // humanoid robto_v3: halaman kendali penuh seperti simulasi_urdf_irl.html (2026-12-07)
  if (robot.type === "humanoid") {
    return (
      <div className="lab-page">
        <KitBar />
        <HumanoidLab robotId={activeId} />
      </div>
    );
  }

  return (
    <div className="lab-page">
      <KitBar />
      <div className="lab">
        <div className="lab-main">
          <Instrument />
        </div>
        <aside className="lab-side" aria-label={"Kendali " + displayName(robot)}>
          <LockNotice />
          {robot.type === "pid" ? <PidPanel /> : <HumanoidPanel />}
        </aside>
      </div>
    </div>
  );
}

/** Kenapa kendali alat terkunci, dan satu tombol untuk membukanya. */
function LockNotice() {
  const target = useLab((s) => s.target);
  const ok = useStore((s) => canControl(s));
  const estop = useStore((s) => s.estop);
  const connected = useStore((s) => s.controls[s.activeId].connected);
  const homingActive = useStore((s) => !!s.homing[s.activeId]?.active);
  const activeId = useStore((s) => s.activeId);

  if (target === "sim") {
    return (
      <div className="notice notice-sim">
        <Icon name="pulse" size={16} />
        <span><b>Simulasi.</b> Semua tombol hanya mengubah simulasi di browser, tidak ada perintah ke alat.</span>
        <button className="btn btn-xs btn-quiet" onClick={() => useLab.getState().setTarget("robot")}>Ke alat</button>
      </div>
    );
  }
  if (ok) return null;
  if (estop) {
    return (
      <div className="notice notice-bad">
        <Icon name="stop" size={16} />
        <span><b>E-Stop aktif.</b> Semua kit dihentikan.</span>
        <button className="btn btn-xs btn-danger" onClick={() => useStore.getState().resetEstop()}>Reset E-Stop</button>
      </div>
    );
  }
  if (!connected) {
    return (
      <div className="notice">
        <Icon name="plug" size={16} />
        <span><b>Belum dikendalikan.</b> Ambil kendali supaya tombol di bawah mengirim perintah ke unit ini.</span>
        <button className="btn btn-xs btn-primary" onClick={() => useStore.getState().setConnected(activeId, true)}>Ambil kendali</button>
      </div>
    );
  }
  if (homingActive) {
    return (
      <div className="notice">
        <Icon name="clock" size={16} />
        <span><b>Homing berjalan.</b> Kendali terbuka lagi setelah selesai.</span>
      </div>
    );
  }
  return (
    <div className="notice">
      <Icon name="gamepad" size={16} />
      <span><b>Controller analog belum terhubung.</b> Sambungkan gamepad atau pilih masukan Mouse.</span>
    </div>
  );
}
