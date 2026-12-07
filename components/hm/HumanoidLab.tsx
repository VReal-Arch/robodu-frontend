"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useStore } from "@/store/store";
import { toast } from "@/store/toast";
import { engine } from "@/lib/engine";
import { hm, serialApi, type HmSource } from "@/lib/hm/engine";
import { hmBus } from "@/lib/hm/bus";
import { useHmTick, useHmVersion } from "@/lib/hm/useHm";
import type { RobotId } from "@/lib/types";
import Icon from "@/components/Icon";
import UrdfStage from "./UrdfStage";
import HmDock from "./HmDock";

// Kendali humanoid (2026-12-07): versi web dari "Kendali Humanoid/simulasi_urdf_irl.html".
// Kiri: kembaran 3D URDF ideal vs aktual. Kanan: 6 tab tuning & uji gerak robto_v3.
// Sumber: Alat (Master Board + ESP-NOW), Simulasi (browser), USB (Web Serial).

const isStop = (line: string) => /^(stop|home)$/i.test(line.trim());

function telemetryFresh(robotId: RobotId) {
  const last = hmBus.latest(robotId);
  return (!!last && Date.now() - last.at < 1500) || engine.ageMs(robotId) < 1500;
}

export default function HumanoidLab({ robotId }: { robotId: RobotId }) {
  useHmVersion();
  useHmTick(500);
  const wsConnected = useStore((s) => s.wsConnected);
  const estop = useStore((s) => s.estop);
  const claimed = useStore((s) => s.controls[robotId]?.connected ?? false);
  const homing = useStore((s) => !!s.homing[robotId]?.active);
  // true setelah pengguna memilih sumber sendiri; sebelum itu halaman boleh pindah ke "Alat" otomatis
  const userPicked = useRef(false);
  const simForced = useRef(false);

  useEffect(() => {
    hm.acquire();
    hm.attachRobot(robotId, (line) => {
      const s = useStore.getState();
      if (!s.wsConnected) return "server terputus";
      if (!isStop(line)) {
        if (s.estop) return "E-Stop aktif";
        if (!s.controls[robotId]?.connected) return "kendali robot belum diambil";
        if (s.homing[robotId]?.active) return "homing berjalan";
      }
      s.sendHmCmd(robotId, line);
      return null;
    });
    userPicked.current = false;
    if (hm.source !== "usb") {
      const q = new URLSearchParams(window.location.search);
      simForced.current = q.get("sim") === "run";
      hm.setSource(simForced.current || !telemetryFresh(robotId) ? "sim" : "robot");
    }
    return () => hm.release();
  }, [robotId]);

  // Robot baru tersambung saat halaman sudah terbuka di Simulasi: pindah ke Alat,
  // kecuali pengguna sudah memilih Simulasi sendiri atau simulasi sedang bergerak.
  useEffect(() => {
    const t = setInterval(() => {
      if (userPicked.current || simForced.current || hm.source !== "sim" || hm.simBusy) return;
      if (!telemetryFresh(robotId)) return;
      hm.setSource("robot");
      hm.logLine("[ALAT] Robot tersambung, sumber otomatis pindah ke Alat.", "info");
    }, 400);
    return () => clearInterval(t);
  }, [robotId]);

  const src = hm.source;
  const live = hm.live;
  const locked = src === "robot" && (!wsConnected || estop || !claimed || homing);

  const pick = (s: HmSource) => {
    userPicked.current = true;
    if (s === "usb") {
      if (hm.usbOpen) return;
      if (!serialApi()) {
        toast({ kind: "info", title: "USB tidak didukung browser ini", body: "Pakai Chrome atau Edge di komputer untuk menyambung robot lewat kabel USB.", key: "hm-usb" });
        return;
      }
      void hm.connectUsb();
      return;
    }
    hm.setSource(s);
  };

  let chip: { cls: string; text: string };
  if (src === "sim") chip = { cls: "src-sim", text: "Simulasi di browser" };
  else if (src === "usb") chip = hm.usbOpen ? { cls: "src-live", text: `USB · ${hm.st.telHz} Hz` } : { cls: "src-wait", text: "USB terputus" };
  else chip = live ? { cls: "src-live", text: `Robot · ${hm.st.telHz} Hz` } : { cls: "src-wait", text: "Menunggu robot" };

  let notice: ReactNode = null;
  if (src === "sim") {
    notice = (
      <div className="notice notice-sim">
        <Icon name="pulse" size={16} />
        <span><b>Simulasi.</b> Tombol & slider hanya menggerakkan robot di browser.</span>
        <button className="btn btn-xs btn-quiet" onClick={() => pick("robot")}>Ke alat</button>
      </div>
    );
  } else if (src === "robot" && locked) {
    if (!wsConnected) {
      notice = (
        <div className="notice notice-bad">
          <Icon name="server" size={16} />
          <span><b>Server terputus.</b> Perintah ke robot tertahan sampai sambungan pulih.</span>
        </div>
      );
    } else if (estop) {
      notice = (
        <div className="notice notice-bad">
          <Icon name="stop" size={16} />
          <span><b>E-Stop aktif.</b> Semua alat dihentikan.</span>
          <button className="btn btn-xs btn-danger" onClick={() => useStore.getState().resetEstop()}>Reset E-Stop</button>
        </div>
      );
    } else if (!claimed) {
      notice = (
        <div className="notice">
          <Icon name="plug" size={16} />
          <span><b>Belum dikendalikan.</b> Ambil kendali supaya tombol mengirim perintah ke robot. STOP tetap bisa.</span>
          <button className="btn btn-xs btn-primary" onClick={() => useStore.getState().setConnected(robotId, true)}>Ambil kendali</button>
        </div>
      );
    } else {
      notice = (
        <div className="notice">
          <Icon name="clock" size={16} />
          <span><b>Homing berjalan.</b> Kendali terbuka lagi setelah selesai.</span>
        </div>
      );
    }
  } else if (src === "usb") {
    notice = (
      <div className="notice notice-sim">
        <Icon name="plug" size={16} />
        <span><b>USB langsung.</b> Perintah dikirim lewat kabel ke ESP32 robot, tanpa Master Board.</span>
        <button className="btn btn-xs btn-quiet" onClick={() => void hm.disconnectUsb(false)}>Putuskan</button>
      </div>
    );
  }

  return (
    <div className="hm-lab">
      <div className="instrument hm-inst">
        <div className="inst-top">
          <div className="seg seg-ink" role="radiogroup" aria-label="Tujuan perintah">
            <button role="radio" aria-checked={src === "robot"} className={src === "robot" ? "on" : ""} onClick={() => pick("robot")} title="Lewat server, Master Board dan ESP-NOW">
              <Icon name="signal" size={14} /> Alat
            </button>
            <button role="radio" aria-checked={src === "sim"} className={src === "sim" ? "on" : ""} onClick={() => pick("sim")} title="Hanya di browser, tanpa robot">
              <Icon name="pulse" size={14} /> Simulasi
            </button>
            <button role="radio" aria-checked={src === "usb"} className={src === "usb" ? "on" : ""} onClick={() => pick("usb")} disabled={hm.usbBusy} title="Kabel USB langsung ke ESP32 robot (Chrome / Edge)">
              <Icon name="plug" size={14} /> USB
            </button>
          </div>
          <span className={"src-chip " + chip.cls}>
            <i />
            {chip.text}
          </span>
          <div className="inst-actions">
            <button
              type="button"
              className={"btn btn-sm " + (hm.st.hil ? "btn-sig" : "btn-ink-line")}
              aria-pressed={hm.st.hil}
              onClick={() => hm.setHil(!hm.st.hil, true)}
              title="IMU robot asli menggerakkan simulasi ideal; servo robot diam"
            >
              HIL {hm.st.hil ? "ON" : "OFF"}
            </button>
            <button type="button" className="btn btn-sm btn-ink-line" disabled={src === "sim" || locked} onClick={() => void hm.send("tel_cfg")} title="Salin semua parameter dari ESP32 robot (tel_cfg)">
              <Icon name="reset" size={14} /> Sinkron
            </button>
            <button type="button" className="btn btn-sm btn-stop" onClick={() => hm.stopAll()} title="Matikan HIL lalu kirim stop (kembali halus ke HOME)">
              <Icon name="stop" size={14} /> Stop / Home
            </button>
          </div>
        </div>
        <UrdfStage onUseSim={() => pick("sim")} onUseUsb={() => pick("usb")} />
      </div>
      <HmDock locked={locked} lockNotice={notice} />
    </div>
  );
}
