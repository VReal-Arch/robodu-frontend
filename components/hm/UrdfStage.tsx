"use client";

import { useEffect, useRef, useState } from "react";
import { hm, HM_FLAG } from "@/lib/hm/engine";
import { clamp } from "@/lib/hm/kin";
import { computeFrame, loadUrdfPack, type UrdfPack, type ViewMode } from "@/lib/hm/urdf";
import { UrdfRenderer, bindOrbit, camPreset, type CamPreset, type OrbitCam } from "@/lib/hm/urdfGl";
import { emitFrame } from "@/lib/hm/frame";
import { useHmVersion } from "@/lib/hm/useHm";

const VIEWS: { v: ViewMode; label: string; title: string }[] = [
  { v: "split", label: "Ideal vs aktual", title: "Dua robot berdampingan: kiri ideal tanpa backlash, kanan sikap aktual" },
  { v: "overlay", label: "Tumpuk", title: "Robot aktual transparan di atas robot ideal" },
  { v: "ideal", label: "Ideal saja", title: "Hanya robot ideal (tanpa backlash)" },
];
const CAMS: { p: CamPreset; label: string }[] = [
  { p: "iso", label: "3/4" },
  { p: "front", label: "Depan" },
  { p: "right", label: "Samping" },
  { p: "back", label: "Belakang" },
  { p: "ankle", label: "Ankle +1 cm" },
];

const sgn = (v: number, d = 1) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d);
const hexToRgb = (s: string): [number, number, number] | null => {
  const m = s.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** Kembaran 3D URDF: robot ideal (kuning) & aktual (teal) + HUD telemetri. */
export default function UrdfStage({ onUseSim, onUseUsb }: { onUseSim: () => void; onUseUsb: () => void }) {
  useHmVersion();
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<Record<string, HTMLElement | null>>({});
  const ovRef = useRef<HTMLDivElement>(null);
  const hudBoxRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ViewMode>("split");
  const [cam, setCam] = useState<CamPreset | null>("iso");
  const [highlight, setHighlight] = useState(true);
  const [worldWalk, setWorldWalk] = useState(false);
  const [flipRoll, setFlipRoll] = useState(false);
  const [load, setLoad] = useState<{ state: "loading" | "ok" | "error"; msg?: string; tris?: number }>({ state: "loading" });
  const [stale, setStale] = useState(false);
  const opts = useRef({ view, highlight, worldWalk, flipRoll });
  opts.current = { view, highlight, worldWalk, flipRoll };
  const camRef = useRef<OrbitCam>(camPreset("iso", "split"));
  const camGoal = useRef<OrbitCam | null>(null);

  const pickCam = (p: CamPreset) => {
    setCam(p);
    camGoal.current = camPreset(p, opts.current.view);
  };
  const pickView = (v: ViewMode) => {
    setView(v);
    if (cam === "ankle") camGoal.current = camPreset("ankle", v);
  };
  const toggleWorld = () => {
    hm.st.worldOffsetX = 0;
    setWorldWalk((w) => !w);
  };

  useEffect(() => {
    // kanvas dibuat baru tiap mount: konteks WebGL lama dilepas (loseContext) saat unmount,
    // jadi kanvas yang sama tidak boleh dipakai ulang (React StrictMode memasang efek dua kali)
    const stage = stageRef.current!;
    const canvas = document.createElement("canvas");
    canvas.className = "hm-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Kembaran 3D robot humanoid. Seret untuk memutar, roda mouse untuk zoom, klik kanan atau Shift untuk menggeser.");
    hostRef.current!.appendChild(canvas);
    let r: UrdfRenderer;
    try {
      r = new UrdfRenderer(canvas);
    } catch (e) {
      setLoad({ state: "error", msg: (e as Error).message });
      canvas.remove();
      return;
    }
    let pack: UrdfPack | null = null;
    let alive = true;
    loadUrdfPack()
      .then((p) => {
        if (!alive) return;
        pack = p;
        r.upload(p);
        setLoad({ state: "ok", tris: p.tris });
      })
      .catch((e: Error) => alive && setLoad({ state: "error", msg: e.message }));

    const unbind = bindOrbit(canvas, () => camRef.current, () => {
      camGoal.current = null;
      setCam(null);
    });

    let visible = true;
    const io = new IntersectionObserver((es) => (visible = es[0]?.isIntersecting ?? true));
    io.observe(stage);

    // bagian kanvas yang tertutup overlay atas & HUD bawah (di ponsel keduanya di luar kanvas = 0)
    const measure = () => {
      const cr = canvas.getBoundingClientRect();
      const ov = ovRef.current?.getBoundingClientRect();
      const hud = hudBoxRef.current?.getBoundingClientRect();
      r.insetTop = ov ? clamp(ov.bottom - cr.top, 0, cr.height) : 0;
      r.insetBottom = hud ? clamp(cr.bottom - hud.top, 0, cr.height) : 0;
    };
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    if (ovRef.current) ro.observe(ovRef.current);
    if (hudBoxRef.current) ro.observe(hudBoxRef.current);

    let bg: [number, number, number] = [0.078, 0.196, 0.184];
    let frameNo = 0;
    let raf = 0;
    let wasStale = false;
    const H = hudRef.current;
    const set = (k: string, v: string) => {
      const el = H[k];
      if (el && el.textContent !== v) el.textContent = v;
    };

    const loop = (ms: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) return;
      frameNo++;
      if (frameNo % 60 === 1) bg = hexToRgb(getComputedStyle(stage).getPropertyValue("--ink-2")) ?? bg;
      const o = opts.current;

      // kamera: meluncur halus ke preset
      const c = camRef.current, g = camGoal.current;
      if (g) {
        let da = g.azim - c.azim;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        c.azim += da * 0.16;
        c.elev += (g.elev - c.elev) * 0.16;
        c.dist += (g.dist - c.dist) * 0.16;
        for (let i = 0; i < 3; i++) c.target[i] += (g.target[i] - c.target[i]) * 0.16;
        if (Math.abs(da) < 1e-3 && Math.abs(g.dist - c.dist) < 1e-4) camGoal.current = null;
      }
      if (o.worldWalk) c.target[0] += (hm.st.worldOffsetX - c.target[0]) * 0.05;

      if (!pack) {
        r.draw(null, c, o.view, ms / 1000, o.highlight, bg);
        return;
      }
      const frame = computeFrame(hm, pack.joints, o.view, { flipActualRoll: o.flipRoll, worldWalk: o.worldWalk });
      r.draw(frame, c, o.view, ms / 1000, o.highlight, bg);

      const st = hm.st, live = hm.live;
      const act = frame.actual, ide = frame.ideal;
      const actP = live ? st.imuPitch : act.pitchDeg;
      const actR = live ? st.imuRoll : act.rollDeg;
      const actY = live ? st.imuYaw : act.yawDeg;
      const actQ = live ? st.quat : act.quat;
      emitFrame({ frame, actP, actR, actY, actQ });

      if (frameNo % 3 !== 0) return;
      set("idealPR", `P ${sgn(ide.pitchDeg)}°  R ${sgn(ide.rollDeg)}°`);
      set("pelvis", `CoM ${st.pose.pelvisX.toFixed(1)}, ${st.pose.pelvisY.toFixed(1)}, ${st.pose.pelvisZ.toFixed(1)} mm`);
      set("actTitle", live ? "Aktual · IMU robot" : "Aktual · simulasi slop");
      set("actPR", `P ${sgn(actP)}°  R ${sgn(actR)}°  Y ${sgn(actY)}°`);
      set("quat", `q ${actQ[0].toFixed(2)} ${sgn(actQ[1], 2)} ${sgn(actQ[2], 2)} ${sgn(actQ[3], 2)}`);
      set("delta", `ΔP ${sgn(actP - ide.pitchDeg)}°  ΔR ${sgn(actR - ide.rollDeg)}°`);
      set("feet", `Angkat kaki L ${ide.clearLm.toFixed(0)} · R ${ide.clearRm.toFixed(0)} mm`);
      set("mode", st.modeLabel);
      set("hz", live ? `${hm.source === "usb" ? "USB" : "Radio"} ${st.telHz} Hz` : hm.source === "sim" ? "Sim 60 Hz" : "—");
      set("wait", st.imuWaitText);
      const bar = H.waitBar;
      if (bar) bar.style.transform = `scaleX(${clamp(st.imuWaitProgress, 0, 1)})`;
      const fallen = live && !!(st.robotFlags & HM_FLAG.FALLEN);
      H.fallen?.classList.toggle("on", fallen);

      const isStale = hm.source === "robot" && !live;
      if (isStale !== wasStale) {
        wasStale = isStale;
        setStale(isStale);
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      unbind();
      r.dispose();
      canvas.remove();
    };
  }, []);

  const live = hm.live;
  const ref = (k: string) => (el: HTMLElement | null) => {
    hudRef.current[k] = el;
  };

  return (
    <div className="hm-stage inst-stage" ref={stageRef}>
      <div ref={hostRef} className="hm-canvas-host" />

      <div className="hm-overlay-top" ref={ovRef}>
        <div className="hm-ov-group">
          <div className="seg seg-ink seg-sm" role="radiogroup" aria-label="Tampilan">
            {VIEWS.map((x) => (
              <button key={x.v} role="radio" aria-checked={view === x.v} title={x.title} className={view === x.v ? "on" : ""} onClick={() => pickView(x.v)}>
                {x.label}
              </button>
            ))}
          </div>
          <div className="hm-chips">
            <button className={"hm-chip" + (highlight ? " on" : "")} aria-pressed={highlight} onClick={() => setHighlight((v) => !v)} title="Sorot bracket ankle +1 cm (Ch3/Ch4)">
              Bracket +1 cm
            </button>
            <button className={"hm-chip" + (worldWalk ? " on" : "")} aria-pressed={worldWalk} onClick={toggleWorld} title="Robot benar-benar maju di lantai saat berjalan">
              Jejak maju
            </button>
            <button className={"hm-chip" + (flipRoll ? " on" : "")} aria-pressed={flipRoll} onClick={() => setFlipRoll((v) => !v)} title="Balik arah miring visual model aktual (kalau pemasangan IMU terbalik)">
              Balik roll aktual
            </button>
          </div>
        </div>
        <div className="seg seg-ink seg-sm" role="radiogroup" aria-label="Kamera">
          {CAMS.map((x) => (
            <button key={x.p} role="radio" aria-checked={cam === x.p} className={cam === x.p ? "on" : ""} onClick={() => pickCam(x.p)}>
              {x.label}
            </button>
          ))}
        </div>
      </div>

      {view !== "ideal" && (
        <div className="hm-split-labels" aria-hidden>
          <span className="hm-tag hm-tag-ideal">{view === "split" ? "Kiri · " : ""}Ideal, tanpa backlash</span>
          <span className="hm-tag hm-tag-act">
            {view === "split" ? "Kanan · " : "Bayangan · "}
            {live ? "aktual dari IMU robot" : "simulasi slop gear"}
          </span>
        </div>
      )}

      <span className="hm-fallen" ref={ref("fallen")} role="alert">Robot jatuh (&gt; 45°)</span>

      <div className="hm-hud" ref={hudBoxRef}>
        <div className="hm-hud-card hm-hud-ideal">
          <b>Ideal</b>
          <span ref={ref("idealPR")} className="mono">P +0.0°  R +0.0°</span>
          <small ref={ref("pelvis")} className="mono">CoM 0, 0, 0 mm</small>
        </div>
        <div className="hm-hud-card hm-hud-act">
          <b ref={ref("actTitle")}>Aktual</b>
          <span ref={ref("actPR")} className="mono">P +0.0°  R +0.0°  Y +0.0°</span>
          <small ref={ref("quat")} className="mono">q 1.00 +0.00 +0.00 +0.00</small>
        </div>
        <div className="hm-hud-card">
          <b>Selisih aktual − ideal</b>
          <span ref={ref("delta")} className="mono">ΔP +0.0°  ΔR +0.0°</span>
          <small ref={ref("feet")} className="mono">Angkat kaki L 0 · R 0 mm</small>
        </div>
        <div className="hm-hud-card">
          <div className="hm-hud-row">
            <b ref={ref("mode")}>IDLE (HOME)</b>
            <small ref={ref("hz")} className="mono">Sim 60 Hz</small>
          </div>
          <div className="hm-wait" aria-hidden>
            <i ref={ref("waitBar")} />
          </div>
          <small ref={ref("wait")} className="mono">Gerbang IMU: siap</small>
        </div>
      </div>

      {load.state === "loading" && (
        <div className="inst-wait">
          <b>Memuat model URDF…</b>
          <span>14 mesh CAD robot humanoid (±70 ribu segitiga).</span>
        </div>
      )}
      {load.state === "error" && (
        <div className="inst-wait">
          <b>Model 3D tidak bisa ditampilkan</b>
          <span>{load.msg}. Tombol & tuning di panel kanan tetap berfungsi.</span>
        </div>
      )}
      {load.state === "ok" && stale && (
        <div className="inst-wait hm-wait-robot">
          <b>Menunggu telemetri robot…</b>
          <span>
            Belum ada data dari humanoid lewat Master Board. Pastikan robot menyala dan sudah {"“"}Robot tersambung{"”"}, atau pakai simulasi / kabel USB dulu.
          </span>
          <div className="hm-wait-actions">
            <button className="btn btn-sm btn-sig" onClick={onUseSim}>Pakai simulasi</button>
            <button className="btn btn-sm btn-ink-line" onClick={onUseUsb}>Hubungkan USB</button>
          </div>
        </div>
      )}
    </div>
  );
}
