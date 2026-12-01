"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useStore } from "@/store/store";
import { getRobot } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { fmt } from "@/lib/format";
import { createSim, stepSim, TwinPid, TwinSample, TwinSim, TwinFamily, PARAM } from "@/lib/twinSim";
import { twinBus } from "@/lib/twinMap";
import Icon from "@/components/Icon";
import type { Twin3DFrame } from "@/components/Twin3D";

// three.js hanya dimuat di browser dan hanya saat tampilan 3D dipakai
const Twin3D = dynamic(() => import("@/components/Twin3D"), {
  ssr: false,
  loading: () => <div className="twin-3d"><div className="twin-3d-loading">Memuat tampilan 3D…</div></div>,
});

// Digital twin: gambar kit yang bergerak mengikuti telemetri alat (LIVE), atau
// mengikuti simulasi di browser kalau alat belum tersambung (SIMULASI).
// Telemetri datang ~10x/detik, jadi gambar dihaluskan supaya tidak patah-patah.

const LIVE_MAX_AGE_MS = 1500;
type Mode = "auto" | "sim";
type View = "3d" | "2d";
const VIEW_KEY = "robodu.twinView";

const D2R = Math.PI / 180;

function lerpAngle(a: number, b: number, k: number) {
  let d = b - a;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  let r = a + d * k;
  while (r > 180) r -= 360;
  while (r <= -180) r += 360;
  return r;
}

// ---------------------------------------------------------------------------
//  Gambar per kit (viewBox 600 x 300)
// ---------------------------------------------------------------------------
function BallBeamView({ s, sp }: { s: TwinSample; sp: number }) {
  const pxPerCm = 16;
  const half = PARAM.ball_beam.halfBeamCm * pxPerCm;
  // sudut positif = sisi sensor (kiri) turun, bola menggelinding ke sensor
  const ang = -s.output;
  const ballX = s.actual * pxPerCm;
  return (
    <g>
      <rect x={290} y={200} width={20} height={70} fill="var(--t3)" />
      <rect x={200} y={268} width={200} height={10} fill="var(--t3)" />
      <g transform={`translate(300 200) rotate(${ang})`}>
        <rect x={-half - 20} y={-6} width={2 * half + 40} height={12} fill="var(--t2)" />
        <rect x={-half - 40} y={-22} width={22} height={22} fill="var(--blue)" />
        <text x={-half - 29} y={-28} textAnchor="middle" className="twin-tag">ToF</text>
        <line x1={sp * pxPerCm} x2={sp * pxPerCm} y1={-34} y2={-8} stroke="var(--orange)" strokeWidth={2} strokeDasharray="4 3" />
        <circle cx={ballX} cy={-6 - 13} r={13} fill="var(--teal)" />
      </g>
      <circle cx={300} cy={200} r={6} fill="var(--t1)" />
    </g>
  );
}

function BiRotorView({ s, running, t }: { s: TwinSample; running: boolean; t: number }) {
  const ang = -s.actual;
  const L = 220;
  const u = s.output;
  const thrL = running ? 40 + u * 0.35 : 0;
  const thrR = running ? 40 - u * 0.35 : 0;
  const spin = running ? Math.abs(Math.sin(t * 40)) : 1;
  return (
    <g>
      <polygon points="300,150 270,280 330,280" fill="var(--t3)" />
      <rect x={220} y={278} width={160} height={10} fill="var(--t3)" />
      <g transform={`translate(300 150) rotate(${ang})`}>
        <rect x={-L} y={-5} width={2 * L} height={10} fill="var(--t2)" />
        {[-1, 1].map((side) => (
          <g key={side} transform={`translate(${side * L} -5)`}>
            <rect x={-10} y={-18} width={20} height={18} fill="var(--t1)" />
            <ellipse cx={0} cy={-22} rx={46 * spin + 4} ry={5} fill="var(--teal)" opacity={0.7} />
            {running && (
              <line
                x1={0} y1={14} x2={0} y2={14 + (side < 0 ? thrL : thrR)}
                stroke="var(--orange)" strokeWidth={4} markerEnd="url(#twin-arrow)"
              />
            )}
            <text x={0} y={-34} textAnchor="middle" className="twin-tag">{side < 0 ? "M1" : "M2"}</text>
          </g>
        ))}
      </g>
      <circle cx={300} cy={150} r={6} fill="var(--t1)" />
    </g>
  );
}

function LinPendView({ s }: { s: TwinSample }) {
  const pxPerMm = 1.15;
  const half = PARAM.lin_pend.halfRailMm * pxPerMm;
  const cx = 300 + s.roll * pxPerMm;
  const len = 120;
  const a = s.actual * D2R; // 0 = tegak, positif condong ke +x
  const tipX = cx + len * Math.sin(a);
  const tipY = 150 - len * Math.cos(a);
  return (
    <g>
      <rect x={300 - half - 30} y={172} width={2 * half + 60} height={8} fill="var(--t3)" />
      <rect x={300 - half - 24} y={156} width={8} height={16} fill="var(--danger)" />
      <rect x={300 + half + 16} y={156} width={8} height={16} fill="var(--danger)" />
      <text x={300 - half - 20} y={198} textAnchor="middle" className="twin-tag">limit</text>
      <text x={300 + half + 20} y={198} textAnchor="middle" className="twin-tag">limit</text>
      <line x1={300} x2={300} y1={182} y2={192} stroke="var(--t2)" />
      <rect x={cx - 34} y={146} width={68} height={26} fill="var(--t2)" />
      <line x1={cx} y1={150} x2={tipX} y2={tipY} stroke="var(--teal)" strokeWidth={7} strokeLinecap="round" />
      <circle cx={tipX} cy={tipY} r={10} fill="var(--teal)" />
      <circle cx={cx} cy={150} r={5} fill="var(--t1)" />
    </g>
  );
}

function RotPendView({ s }: { s: TwinSample }) {
  // kiri: tampak atas (sudut lengan), kanan: tampak samping (sudut pendulum)
  const arm = s.roll * D2R;
  const r = 80;
  const ax = 160 + r * Math.sin(arm);
  const ay = 160 - r * Math.cos(arm);
  const p = s.actual * D2R;
  const len = 110;
  const px = 450 + len * Math.sin(p);
  const py = 160 - len * Math.cos(p);
  const lim = PARAM.rot_pend.armLimit * D2R;
  return (
    <g>
      <text x={160} y={40} textAnchor="middle" className="twin-tag">tampak atas · lengan</text>
      <circle cx={160} cy={160} r={r + 18} fill="none" stroke="var(--border)" strokeWidth={2} />
      <path
        d={`M ${160 + (r + 18) * Math.sin(-lim)} ${160 - (r + 18) * Math.cos(-lim)} A ${r + 18} ${r + 18} 0 1 1 ${160 + (r + 18) * Math.sin(lim)} ${160 - (r + 18) * Math.cos(lim)}`}
        fill="none" stroke="var(--teal-mid)" strokeWidth={4}
      />
      <circle cx={160} cy={160} r={22} fill="var(--t3)" />
      <line x1={160} y1={160} x2={ax} y2={ay} stroke="var(--t2)" strokeWidth={10} strokeLinecap="round" />
      <circle cx={ax} cy={ay} r={8} fill="var(--teal)" />
      <text x={450} y={40} textAnchor="middle" className="twin-tag">tampak samping · pendulum</text>
      <rect x={380} y={156} width={140} height={10} fill="var(--t2)" />
      <rect x={440} y={166} width={20} height={110} fill="var(--t3)" />
      <line x1={450} y1={160} x2={px} y2={py} stroke="var(--teal)" strokeWidth={7} strokeLinecap="round" />
      <circle cx={450} cy={160} r={5} fill="var(--t1)" />
    </g>
  );
}

function HumanoidView({ s, gait, t }: { s: TwinSample; gait: string; t: number }) {
  const walk = gait === "walk";
  const sw = walk ? Math.sin(t * 6) * 18 : 0;
  return (
    <g transform={`translate(300 250) rotate(${s.roll})`}>
      <line x1={-14} y1={0} x2={-14 - sw * 0.4} y2={-70} stroke="var(--t2)" strokeWidth={9} strokeLinecap="round" />
      <line x1={14} y1={0} x2={14 + sw * 0.4} y2={-70} stroke="var(--t2)" strokeWidth={9} strokeLinecap="round" />
      <rect x={-34} y={-150} width={68} height={84} fill="var(--teal)" transform={`rotate(${s.pitch * 0.5} 0 -70)`} />
      <line x1={-34} y1={-140} x2={-58} y2={-90 + sw * 0.5} stroke="var(--t2)" strokeWidth={8} strokeLinecap="round" />
      <line x1={34} y1={-140} x2={58} y2={-90 - sw * 0.5} stroke="var(--t2)" strokeWidth={8} strokeLinecap="round" />
      <rect x={-20} y={-186} width={40} height={32} fill="var(--t1)" />
      <rect x={-12} y={-176} width={8} height={6} fill="var(--teal)" />
      <rect x={4} y={-176} width={8} height={6} fill="var(--teal)" />
    </g>
  );
}

// ---------------------------------------------------------------------------

export default function DigitalTwin() {
  const activeId = useStore((s) => s.activeId);
  const ctrl = useStore((s) => s.controls[s.activeId]);
  const robot = getRobot(activeId);
  const family = robot.family as TwinFamily;

  const [mode, setMode] = useState<Mode>("auto");
  const [view, setView] = useState<View>("3d");
  const [fail3d, setFail3d] = useState("");
  const [simRun, setSimRun] = useState(false);
  const [simSp, setSimSp] = useState(0);
  const [simPid, setSimPid] = useState<TwinPid>(robot.type === "pid" ? { ...robot.pidDef } : { kp: 0, ki: 0, kd: 0 });
  const [, setFrame] = useState(0);

  const simRef = useRef<TwinSim | null>(null);
  const shown = useRef<TwinSample>({ actual: 0, output: 0, roll: 0, pitch: 0, mode: "" });
  const tRef = useRef(0);
  const srcRef = useRef<"live" | "sim">("sim");
  // simulasi humanoid: gait dari link (?gait=walk), gait pilihan di Control, atau "walk" kalau masih idle
  const [linkGait, setLinkGait] = useState<"" | "stand" | "balance" | "walk">("");
  const simGait = linkGait || (ctrl.gait === "idle" ? "walk" : ctrl.gait);
  const inp = useRef({ simRun, simSp, simPid, gait: simGait });
  inp.current = { simRun, simSp, simPid, gait: simGait };

  useEffect(() => {
    const v = window.localStorage.getItem(VIEW_KEY);
    if (v === "2d" || v === "3d") setView(v);
  }, []);
  const pickView = (v: View) => {
    setView(v);
    window.localStorage.setItem(VIEW_KEY, v);
  };

  // dibaca Twin3D tiap frame (lewat ref, jadi tidak ikut render ulang React)
  const read3d = useCallback((): Twin3DFrame => {
    const st = useStore.getState();
    const id = st.activeId;
    const isLive = srcRef.current === "live";
    const sample = shown.current;
    const run = isLive ? engine.rxInfo(id)?.state === "balancing" : inp.current.simRun;
    const hud = isLive
      ? `paket ${fmt(engine.ageMs(id) / 1000, 1)} s lalu`
      : run ? "simulasi berjalan" : "simulasi berhenti";
    return {
      s: sample,
      running: run,
      setpoint: isLive ? st.controls[id].setpoint : inp.current.simSp,
      hud: hud + (sample.mode ? ` · ${sample.mode}` : ""),
    };
  }, []);

  // ganti kit -> simulasi baru, parameter awal dari default kit.
  // Link ?sim=run langsung menjalankan simulasi (untuk demo / presentasi).
  useEffect(() => {
    simRef.current = createSim(family);
    const q = new URLSearchParams(window.location.search);
    setSimRun(q.get("sim") === "run");
    const g = q.get("gait");
    setLinkGait(g === "stand" || g === "balance" || g === "walk" ? g : "");
    setSimSp(0);
    setSimPid(robot.type === "pid" ? { ...robot.pidDef } : { kp: 0, ki: 0, kd: 0 });
    shown.current = { ...simRef.current.sample() };
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      tRef.current += dt;
      const st = useStore.getState();
      const id = st.activeId;
      const age = engine.ageMs(id);
      // Melihat tidak butuh Connect: begitu alat mengirim telemetri, twin
      // mengikutinya. Connect di Settings tetap syarat untuk MENGONTROL alat.
      const live = mode === "auto" && age < LIVE_MAX_AGE_MS;
      srcRef.current = live ? "live" : "sim";
      if (live) {
        const t = engine.telemetry(id);
        const k = 1 - Math.exp(-dt * 12); // haluskan paket 10 Hz
        const cur = shown.current;
        const ang = family === "lin_pend" || family === "rot_pend";
        shown.current = {
          actual: ang ? lerpAngle(cur.actual, t.actual, k) : cur.actual + (t.actual - cur.actual) * k,
          output: cur.output + (t.output - cur.output) * k,
          roll: cur.roll + (t.roll - cur.roll) * k,
          pitch: cur.pitch + (t.pitch - cur.pitch) * k,
          mode: engine.rxInfo(id)?.state ?? "",
        };
      } else if (simRef.current) {
        const i = inp.current;
        stepSim(simRef.current, dt, { running: i.simRun, setpoint: i.simSp, pid: i.simPid, gait: i.gait });
        shown.current = simRef.current.sample();
      }
      twinBus.id = id;
      twinBus.source = srcRef.current;
      twinBus.sample = shown.current;
      twinBus.ageMs = age;
      setFrame((f) => (f + 1) % 1_000_000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode, family]);

  const s = shown.current;
  const live = srcRef.current === "live";
  const isPid = robot.type === "pid";
  // live: status dari telemetri alat, bukan dari tombol di web
  const running = live ? engine.rxInfo(activeId)?.state === "balancing" : simRun;
  const sp = live ? ctrl.setpoint : simSp;
  const age = engine.ageMs(activeId);

  const setPidKey = (k: keyof TwinPid, v: string) => {
    const n = parseFloat(v);
    if (isFinite(n) && n >= 0) setSimPid((p) => ({ ...p, [k]: n }));
  };

  return (
    <div className="card twin-card">
      <div className="card-title">
        <span className="card-title-robot">
          <span className="card-title-emoji">{robot.icon}</span> Digital Twin — {robot.name}
        </span>
        <span className={"chip " + (live ? "chip-teal" : "chip-warn")}>
          {live ? "● Live dari alat" : "◌ Simulasi"}
        </span>
      </div>

      <div className="twin-toolbar">
        <div className="mode-selector twin-mode" role="tablist" aria-label="Sumber data twin">
          <button className={"mode-btn" + (mode === "auto" ? " active" : "")} onClick={() => setMode("auto")}>
            <Icon name="signal" size={13} /> Otomatis
          </button>
          <button className={"mode-btn" + (mode === "sim" ? " active" : "")} onClick={() => setMode("sim")}>
            <Icon name="pulse" size={13} /> Simulasi saja
          </button>
        </div>
        <div className="mode-selector twin-view" role="tablist" aria-label="Tampilan twin">
          <button className={"mode-btn" + (view === "3d" && !fail3d ? " active" : "")} onClick={() => { setFail3d(""); pickView("3d"); }}>
            3D
          </button>
          <button className={"mode-btn" + (view === "2d" || fail3d ? " active" : "")} onClick={() => pickView("2d")}>
            2D
          </button>
        </div>
      </div>

      {view === "3d" && !fail3d && <Twin3D family={family} read={read3d} onFail={setFail3d} />}
      {fail3d && (
        <p className="twin-note twin-fail">
          {fail3d === "webgl"
            ? "Browser ini tidak mendukung WebGL, jadi twin tampil 2D."
            : "Model 3D gagal dimuat, jadi twin tampil 2D. Coba muat ulang halaman."}
        </p>
      )}
      {(view === "2d" || fail3d) && <svg className="twin-svg" viewBox="0 0 600 300" role="img" aria-label={"Digital twin " + robot.name}>
        <defs>
          <marker id="twin-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--orange)" />
          </marker>
        </defs>
        {family === "ball_beam" && <BallBeamView s={s} sp={sp} />}
        {family === "bi_rotor" && <BiRotorView s={s} running={running} t={tRef.current} />}
        {family === "lin_pend" && <LinPendView s={s} />}
        {family === "rot_pend" && <RotPendView s={s} />}
        {family === "humanoid" && <HumanoidView s={s} gait={live ? ctrl.gait : simRun ? simGait : "idle"} t={tRef.current} />}
        <text x={12} y={22} className="twin-mono">
          {live ? `paket ${fmt(age / 1000, 1)} s lalu` : running ? "simulasi berjalan" : "simulasi berhenti"}
          {s.mode ? ` · ${s.mode}` : ""}
        </text>
      </svg>}

      {live ? (
        <p className="twin-note">
          Gambar mengikuti telemetri alat (paket 17 byte slave → Master Board → server). Gerakkan kit dengan tangan atau
          jalankan dari Control &amp; Tuning, twin ikut bergerak.
        </p>
      ) : (
        <div className="twin-sim">
          <p className="twin-note">
            {mode === "sim"
              ? "Mode Simulasi saja dipilih."
              : "Belum ada telemetri dari alat ini, jadi yang tampil simulasi."}{" "}
            Simulasi memakai hukum kendali firmware dan parameter fisik perkiraan.
            Simulasi tidak mengirim perintah ke alat.
          </p>
          <div className="twin-sim-row">
            <button className={"btn btn-sm " + (simRun ? "btn-danger" : "btn-primary")} onClick={() => setSimRun((v) => !v)}>
              <Icon name={simRun ? "pause" : "play"} size={13} /> {simRun ? "Stop" : "Start"} simulasi
            </button>
            <button className="btn btn-sm btn-outline" onClick={() => simRef.current?.kick()}>Beri gangguan</button>
            <button className="btn btn-sm btn-outline" onClick={() => { simRef.current?.reset(); setSimRun(false); }}>Reset</button>
          </div>
          {isPid && (
            <div className="twin-sim-grid">
              <label>
                <span>Setpoint ({robot.type === "pid" ? robot.yUnit : ""})</span>
                <input
                  type="number" value={simSp} step={robot.type === "pid" ? robot.setStep : 1}
                  onChange={(e) => {
                    const n = parseFloat(e.target.value);
                    if (isFinite(n) && robot.type === "pid") setSimSp(Math.max(robot.setMin, Math.min(robot.setMax, n)));
                  }}
                />
              </label>
              {(["kp", "ki", "kd"] as const).map((k) => (
                <label key={k}>
                  <span>{k.toUpperCase()}</span>
                  <input type="number" value={simPid[k]} step={0.1} min={0} onChange={(e) => setPidKey(k, e.target.value)} />
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
