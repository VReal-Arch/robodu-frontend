"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/store/store";
import { displayName, getRobot, shownY } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { fmt } from "@/lib/format";

// Handshake = pertukaran sinyal awal supaya web dan alat mulai dari keadaan
// yang sama. Tiap baris adalah satu sambungan di jalur:
//   browser -> server (WebSocket) -> broker MQTT -> Master Board -> kit (ESP-NOW)
// Status dihitung ulang tiap 0,5 s dari data yang memang diterima web.

type St = "ok" | "wait" | "bad" | "info";

interface Step {
  arah: string;
  judul: string;
  detail: string;
  st: St;
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

// Uptime server dibulatkan supaya mudah dibaca; kecil terus = server sering di-restart.
function uptimeText(sec: number) {
  if (sec < 120) return `${sec} detik`;
  if (sec < 7200) return `${Math.round(sec / 60)} menit`;
  return `${Math.round(sec / 3600)} jam`;
}

export default function HandshakePanel({ compact = false }: { compact?: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);

  const s = useStore();
  const hs = s.handshake;
  const id = s.activeId;
  const robot = getRobot(id);
  const ctrl = s.controls[id];
  const rx = engine.rxInfo(id);
  const age = engine.ageMs(id);
  const now = Date.now();
  const watchdog = hs.ack?.watchdogMs ?? 6000;
  const ms = (t: number) => (t && hs.wsOpenAt ? `(+${fmt((t - hs.wsOpenAt) / 1000, 2)} s)` : "");

  const steps: Step[] = [];
  steps.push({
    arah: "Browser → Server",
    judul: "WebSocket terbuka",
    detail: hs.wsOpenAt ? new Date(hs.wsOpenAt).toLocaleTimeString() : "menyambung…",
    st: s.wsConnected ? "ok" : "wait",
  });
  steps.push({
    arah: "Browser → Server",
    judul: "HELLO (identitas dashboard)",
    detail: hs.helloAt ? `terkirim ${ms(hs.helloAt)}` : "menunggu WebSocket",
    st: hs.helloAt ? "ok" : "wait",
  });
  const ackLate = !hs.ack && hs.helloAt && now - hs.helloAt > 3000;
  steps.push({
    arah: "Server → Browser",
    judul: "HELLO_ACK",
    detail: hs.ack
      ? `${hs.ack.server} ${hs.ack.version} · watchdog ${hs.ack.watchdogMs} ms · ${hs.ack.robotsOnline}/${hs.ack.robotsTotal} robot online` +
        (hs.ack.uptimeS !== undefined ? ` · server menyala ${uptimeText(hs.ack.uptimeS)}` : "") +
        ` ${ms(hs.ackAt)}`
      : ackLate
      ? "tidak dibalas: backend versi lama (handshake tetap jalan lewat snapshot)"
      : "menunggu balasan",
    st: hs.ack ? "ok" : ackLate ? "info" : "wait",
  });
  steps.push({
    arah: "Server → Browser",
    judul: "Snapshot state awal",
    detail: hs.snapshotAt ? `setpoint, PID, status semua robot diterima ${ms(hs.snapshotAt)}` : "menunggu",
    st: hs.snapshotAt ? "ok" : "wait",
  });
  steps.push({
    arah: "Server ↔ Broker",
    judul: "MQTT (HiveMQ)",
    detail: !s.wsConnected ? "—" : s.brokerConnected ? "tersambung" : "server kehilangan broker",
    st: !s.wsConnected ? "wait" : s.brokerConnected ? "ok" : "bad",
  });
  steps.push({
    arah: "Master Board → Server",
    judul: `Telemetri ${robot.id}`,
    detail: rx
      ? age < watchdog
        ? `${fmt(rx.hz, 1)} paket/s · terakhir ${fmt(age / 1000, 1)} s lalu · ${rx.count} paket`
        : `berhenti ${fmt(age / 1000, 0)} s (watchdog ${watchdog / 1000} s)`
      : "belum ada paket (Master Board mati / belum online)",
    st: rx ? (age < watchdog ? "ok" : "bad") : "wait",
  });
  steps.push({
    arah: "Kit → Master Board",
    judul: "Link ESP-NOW & sensor kit",
    detail: !rx || age >= watchdog
      ? "—"
      : rx.state === "fault"
      ? "fault: kit tidak terdengar, sensor tidak sah, atau fault di slave"
      : `kit menjawab · status ${rx.state}`,
    st: !rx || age >= watchdog ? "wait" : rx.state === "fault" ? "bad" : "ok",
  });
  if (robot.type === "pid") {
    const sync =
      rx && rx.pid && age < watchdog
        ? near(rx.pid.kp, ctrl.pid.kp, 1e-3) && near(rx.pid.ki, ctrl.pid.ki, 1e-3) && near(rx.pid.kd, ctrl.pid.kd, 1e-3) && near(rx.setpoint, ctrl.setpoint, 0.05)
        : null;
    steps.push({
      arah: "Web ⇄ Alat",
      judul: "Sinkron setpoint & PID",
      detail:
        sync === null
          ? "—"
          : sync
          ? `sama: sp ${fmt(shownY(robot, rx!.setpoint))} · Kp ${fmt(rx!.pid!.kp, 2)} Ki ${fmt(rx!.pid!.ki, 2)} Kd ${fmt(rx!.pid!.kd, 2)}`
          : `beda: alat sp ${fmt(shownY(robot, rx!.setpoint))} Kp ${fmt(rx!.pid!.kp, 2)} · web sp ${fmt(shownY(robot, ctrl.setpoint))} Kp ${fmt(ctrl.pid.kp, 2)}`,
      st: sync === null ? "wait" : sync ? "ok" : "info",
    });
  }

  const done = steps.filter((x) => x.st === "ok").length;
  const all = steps.every((x) => x.st === "ok" || x.st === "info");

  return (
    <div className="card">
      <div className="card-title">
        <span>Handshake Koneksi</span>
        <span className={"chip chip-sm " + (all ? "chip-teal" : steps.some((x) => x.st === "bad") ? "chip-red" : "chip-warn")}>
          {all ? "Sinkron" : `${done}/${steps.length}`}
        </span>
      </div>
      {!compact && (
        <p className="twin-note" style={{ marginTop: 0 }}>
          Pertukaran sinyal awal antara web dan {displayName(robot)}. Semua baris hijau berarti web dan alat memakai
          keadaan yang sama.
        </p>
      )}
      <ol className="hs-list">
        {steps.map((x, i) => (
          <li key={i} className={"hs-step hs-" + x.st}>
            <span className="hs-dot" aria-hidden />
            <div>
              <div className="hs-head">
                <span className="hs-arah">{x.arah}</span>
                <b>{x.judul}</b>
              </div>
              <div className="hs-detail">{x.detail}</div>
            </div>
          </li>
        ))}
      </ol>
      <div className="hs-foot">
        <span>Waktu pulang-pergi (RTT)</span>
        <b>{hs.rttMs === null ? "—" : `${hs.rttMs} ms`}</b>
      </div>
    </div>
  );
}
