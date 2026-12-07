"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useStore } from "@/store/store";
import { useLab } from "@/store/lab";
import { getRobot, displayName, shownY } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { fmt } from "@/lib/format";
import { createSim, stepSim, type TwinSample, type TwinSim, type TwinFamily } from "@/lib/twinSim";
import { twinBus, SENSOR_MAP } from "@/lib/twinMap";
import { recordSim, clearSim } from "@/lib/labSim";
import { GAIT_CODES, MODE_INFO, type HumMode } from "@/lib/humanoid";
import { NO_HOMING, startBlockedByHoming } from "@/lib/homing";
import * as act from "@/lib/labActions";
import type { Twin3DFrame } from "@/components/Twin3D";
import TwinSvg from "@/components/lab/TwinSvg";
import LabChart from "@/components/lab/LabChart";
import Icon from "@/components/Icon";

// Panel instrumen halaman Kontrol & Twin: twin 3D/2D + angka utama + grafik +
// tombol jalan. Satu loop requestAnimationFrame mengambil sampel dari telemetri
// alat (tujuan "Alat") atau menjalankan simulasi (tujuan "Simulasi").

const Twin3D = dynamic(() => import("@/components/Twin3D"), {
  ssr: false,
  loading: () => <div className="twin-3d"><div className="twin-3d-loading">Memuat tampilan 3D…</div></div>,
});

const LIVE_MAX_AGE_MS = 1500;
type Src = "live" | "sim" | "wait";

function lerpAngle(a: number, b: number, k: number) {
  let d = b - a;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  let r = a + d * k;
  while (r > 180) r -= 360;
  while (r <= -180) r += 360;
  return r;
}

/** Angka yang ditampilkan di atas twin, per kit. */
function readoutRows(family: TwinFamily) {
  return SENSOR_MAP[family].filter((r) => r.kind !== "Status").slice(0, 3);
}

export default function Instrument() {
  const activeId = useStore((s) => s.activeId);
  const ctrl = useStore((s) => s.controls[s.activeId]);
  const homing = useStore((s) => s.homing[s.activeId] ?? NO_HOMING);
  const estop = useStore((s) => s.estop);
  const target = useLab((s) => s.target);
  const view = useLab((s) => s.view);
  const simRun = useLab((s) => s.simRun);
  const simHum = useLab((s) => s.humMode);
  const kickSeq = useLab((s) => s.kickSeq);
  const resetSeq = useLab((s) => s.resetSeq);
  const robot = getRobot(activeId);
  const family = robot.family as TwinFamily;
  const isPid = robot.type === "pid";

  const simRef = useRef<TwinSim | null>(null);
  const shown = useRef<TwinSample>({ actual: 0, output: 0, roll: 0, pitch: 0, mode: "" });
  const srcRef = useRef<Src>("sim");
  const tRef = useRef(0);
  const [src, setSrc] = useState<Src>("sim");
  const [fail3d, setFail3d] = useState("");
  // Twin3D dipasang sekali begitu tampilan 3D pernah dibuka, lalu dibiarkan hidup
  // (disembunyikan saat 2D) supaya pindah 2D <-> 3D tidak membuat ulang renderer.
  const [used3d, setUsed3d] = useState(view === "3d");
  useEffect(() => {
    if (view === "3d") setUsed3d(true);
  }, [view]);
  const roRefs = useRef<(HTMLElement | null)[]>([]);
  const hzRef = useRef<HTMLSpanElement>(null);

  // kit/unit berganti -> simulasi baru
  useEffect(() => {
    simRef.current = createSim(family);
    clearSim();
    shown.current = { ...simRef.current.sample() };
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (kickSeq) simRef.current?.kick();
  }, [kickSeq]);
  useEffect(() => {
    if (!resetSeq || !simRef.current) return;
    simRef.current.reset();
    clearSim();
  }, [resetSeq]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let uiAcc = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      tRef.current += dt;
      const S = useStore.getState();
      const L = useLab.getState();
      const id = S.activeId;
      const r = getRobot(id);
      let next: Src;
      if (L.target === "sim" && simRef.current) {
        const sp = L.simSp;
        stepSim(simRef.current, dt, { running: L.simRun, setpoint: sp, pid: L.simPid, gait: L.humMode });
        shown.current = simRef.current.sample();
        recordSim(dt, shown.current, sp);
        next = "sim";
      } else if (engine.ageMs(id) < LIVE_MAX_AGE_MS) {
        const t = engine.telemetry(id);
        const k = 1 - Math.exp(-dt * 12); // haluskan paket 10 Hz
        const cur = shown.current;
        const ang = r.family === "lin_pend" || r.family === "rot_pend";
        shown.current = {
          actual: ang ? lerpAngle(cur.actual, t.actual, k) : cur.actual + (t.actual - cur.actual) * k,
          output: r.type === "humanoid" ? t.output : cur.output + (t.output - cur.output) * k,
          roll: cur.roll + (t.roll - cur.roll) * k,
          pitch: cur.pitch + (t.pitch - cur.pitch) * k,
          mode: engine.rxInfo(id)?.state ?? "",
        };
        next = "live";
      } else {
        next = "wait";
      }
      twinBus.id = id;
      twinBus.source = next === "wait" ? "none" : next;
      twinBus.sample = shown.current;
      twinBus.ageMs = engine.ageMs(id);
      if (next !== srcRef.current) {
        srcRef.current = next;
        setSrc(next);
      }
      // angka di atas twin: 10x per detik, langsung ke DOM (tanpa render ulang React)
      uiAcc += dt;
      if (uiAcc >= 0.1) {
        uiAcc = 0;
        const rows = readoutRows(r.family as TwinFamily);
        rows.forEach((row, i) => {
          const el = roRefs.current[i];
          const raw = row.calc ? row.calc(shown.current) : shown.current[row.key];
          if (el) el.textContent = next === "wait" ? "—" : fmt(row.key === "actual" ? shownY(r, raw) : raw, row.digits);
        });
        const spEl = roRefs.current[3];
        if (spEl && r.type === "pid") spEl.textContent = fmt(shownY(r, L.target === "sim" ? L.simSp : S.controls[id].setpoint), 1);
        if (hzRef.current) {
          const rx = engine.rxInfo(id);
          hzRef.current.textContent =
            next === "live" ? `${fmt(rx?.hz ?? 0, 0)} Hz · ${fmt(engine.ageMs(id) / 1000, 1)} s` : next === "sim" ? "di browser" : "tidak ada paket";
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // keadaan untuk Twin3D, dibaca tiap frame
  const read3d = useCallback((): Twin3DFrame => {
    const S = useStore.getState();
    const L = useLab.getState();
    const id = S.activeId;
    const sim = L.target === "sim";
    const running = sim ? L.simRun : engine.rxInfo(id)?.state === "balancing";
    const s = shown.current;
    let mode: HumMode = sim ? L.humMode : (S.controls[id].gait as HumMode);
    if (!sim && srcRef.current === "live") mode = GAIT_CODES[Math.max(0, Math.min(4, Math.round(s.output)))] ?? mode;
    return {
      s,
      running,
      setpoint: sim ? L.simSp : S.controls[id].setpoint,
      hud: s.mode && getRobot(id).type === "pid" ? s.mode : "",
      hum: { mode, joints: L.joints, walk: L.walk },
    };
  }, []);

  const rows = readoutRows(family);
  const humMode: HumMode = target === "sim" ? simHum : (ctrl.gait as HumMode);
  const running = target === "sim" ? simRun : ctrl.running;
  const startLocked = target === "robot" && !ctrl.running && startBlockedByHoming(homing);
  const srcLabel =
    src === "live" ? "Live dari alat" : src === "sim" ? "Simulasi" : "Menunggu data alat";

  return (
    <section className={"instrument" + (src === "wait" ? " is-wait" : "")} aria-label={"Twin dan grafik " + displayName(robot)}>
      <div className="inst-top">
        <div className="seg seg-ink" role="radiogroup" aria-label="Tujuan kendali">
          <button role="radio" aria-checked={target === "robot"} className={target === "robot" ? "on" : ""} onClick={() => useLab.getState().setTarget("robot")}>
            <Icon name="signal" size={14} /> Alat
          </button>
          <button role="radio" aria-checked={target === "sim"} className={target === "sim" ? "on" : ""} onClick={() => useLab.getState().setTarget("sim")}>
            <Icon name="pulse" size={14} /> Simulasi
          </button>
        </div>
        <span className={"src-chip src-" + src}>
          <i /> {srcLabel} <span ref={hzRef} className="src-hz" />
        </span>
        <div className="inst-actions">
          {isPid ? (
            <button
              className={"btn btn-sm " + (running ? "btn-stop" : "btn-go")}
              disabled={estop || startLocked}
              title={startLocked ? "Selesaikan homing dulu" : running ? "Stop (Spasi)" : undefined}
              onClick={() => act.setRun(!running)}
            >
              <Icon name={running ? "pause" : "play"} size={14} />
              {running ? "Stop" : target === "sim" ? "Jalankan" : "Start"}
            </button>
          ) : (
            <button className="btn btn-sm btn-stop" disabled={estop} onClick={() => act.setHumMode("idle")} title="Idle (Spasi)">
              <Icon name="pause" size={14} /> Idle
            </button>
          )}
          {target === "sim" && (
            <>
              <button className="btn btn-sm btn-ink-line" onClick={() => useLab.getState().kick()}>Gangguan</button>
              <button className="btn btn-sm btn-ink-line" onClick={() => useLab.getState().resetSim()} aria-label="Ulangi simulasi" title="Ulangi simulasi">
                <Icon name="reset" size={14} />
              </button>
            </>
          )}
        </div>
        <div className="seg seg-ink seg-sm" role="radiogroup" aria-label="Tampilan">
          {(["3d", "2d"] as const).map((v) => (
            <button key={v} role="radio" aria-checked={view === v && !(v === "3d" && fail3d)}
              className={view === v && !(v === "3d" && fail3d) ? "on" : ""}
              onClick={() => { setFail3d(""); useLab.getState().setView(v); }}>
              {v.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="inst-stage">
        {used3d && !fail3d && (
          <Twin3D family={family} read={read3d} onFail={setFail3d} active={view === "3d"} />
        )}
        {(view === "2d" || !!fail3d) && (
          <Svg2D family={family} shown={shown} tRef={tRef} label={"Twin 2D " + robot.name} />
        )}
        <dl className="inst-ro">
          {rows.map((r, i) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd><span ref={(el) => { roRefs.current[i] = el; }}>—</span><small>{r.unit}</small></dd>
            </div>
          ))}
          {!isPid && (
            <div className="ro-sp">
              <dt>Mode</dt>
              <dd className="ro-text">{MODE_INFO[humMode]?.label ?? humMode}</dd>
            </div>
          )}
          {target === "robot" && homing.needed && (
            <div className={homing.homed && !homing.active ? "" : "ro-sp"}>
              <dt>Homing</dt>
              <dd className="ro-text">{homing.active ? "berjalan" : homing.failed ? "gagal" : homing.homed ? "selesai" : "belum"}</dd>
            </div>
          )}
          {isPid && (
            <div className="ro-sp">
              <dt>Setpoint</dt>
              <dd><span ref={(el) => { roRefs.current[3] = el; }}>—</span><small>{robot.type === "pid" ? robot.yUnit : ""}</small></dd>
            </div>
          )}
        </dl>
        {fail3d && <p className="inst-note">Tampilan 3D tidak tersedia di browser ini, memakai 2D.</p>}
        {src === "wait" && (
          <div className="inst-wait">
            <b>Belum ada data dari {displayName(robot)}</b>
            <span>Nyalakan unit dan pastikan Master Board online. Sambil menunggu, pakai simulasi.</span>
            <button className="btn btn-sm btn-sig" onClick={() => useLab.getState().setTarget("sim")}>
              <Icon name="pulse" size={14} /> Pakai simulasi
            </button>
          </div>
        )}
      </div>

      <LabChart />

    </section>
  );
}

/** Tampilan 2D: render ulang hanya SVG ini tiap frame. */
function Svg2D({ family, shown, tRef, label }: {
  family: TwinFamily;
  shown: React.MutableRefObject<TwinSample>;
  tRef: React.MutableRefObject<number>;
  label: string;
}) {
  const [, setF] = useState(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setF((f) => (f + 1) % 1e6);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const S = useStore.getState();
  const L = useLab.getState();
  const sim = L.target === "sim";
  const sp = sim ? L.simSp : S.controls[S.activeId].setpoint;
  const running = sim ? L.simRun : S.controls[S.activeId].running;
  const gait = sim ? L.humMode : S.controls[S.activeId].gait;
  return (
    <div className="twin-2d">
      <TwinSvg family={family} s={shown.current} sp={sp} running={running} t={tRef.current} gait={gait} label={label} />
    </div>
  );
}
