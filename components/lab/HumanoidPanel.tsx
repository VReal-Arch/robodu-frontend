"use client";

import { useEffect } from "react";
import { useStore, canControl } from "@/store/store";
import { useLab } from "@/store/lab";
import {
  BALANCE_DEFAULT, BALANCE_MAX, HumMode, MODE_INFO, PARTS, POSES, WALK_DIRS, joint, walkLabel,
} from "@/lib/humanoid";
import { fmt } from "@/lib/format";
import { twinBus } from "@/lib/twinMap";
import * as act from "@/lib/labActions";
import RangeField from "@/components/ui/RangeField";
import LiveValue from "@/components/LiveValue";
import Icon, { IconName } from "@/components/Icon";

const MODES: { m: HumMode; icon: IconName }[] = [
  { m: "idle", icon: "pause" },
  { m: "stand", icon: "user" },
  { m: "balance", icon: "scale" },
  { m: "walk", icon: "walk" },
  { m: "pose", icon: "sliders" },
];

// Panah untuk tombol arah jalan (grid 3x3)
const DIR_GLYPH: Record<string, string> = {
  "putar-kiri": "↺", maju: "↑", "putar-kanan": "↻", kiri: "←", diam: "■", kanan: "→", mundur: "↓",
};
// Keyboard: W/S maju-mundur, A/D geser, Q/E putar, X di tempat
const KEY_DIR: Record<string, string> = { w: "maju", s: "mundur", a: "kiri", d: "kanan", q: "putar-kiri", e: "putar-kanan", x: "diam" };

export default function HumanoidPanel() {
  const ctrlGait = useStore((s) => s.controls[s.activeId].gait);
  const ok = useStore((s) => canControl(s));
  const target = useLab((s) => s.target);
  const simMode = useLab((s) => s.humMode);
  const joints = useLab((s) => s.joints);
  const mirror = useLab((s) => s.mirror);
  const part = useLab((s) => s.part);
  const walk = useLab((s) => s.walk);
  const balance = useLab((s) => s.balance);
  const sim = target === "sim";
  const off = !sim && !ok;
  const mode: HumMode = sim ? simMode : (ctrlGait as HumMode);

  // keyboard arah jalan, hanya saat mode Walking dan fokus tidak di kotak isian
  useEffect(() => {
    if (mode !== "walk") return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const d = WALK_DIRS.find((x) => x.key === KEY_DIR[e.key.toLowerCase()]);
      if (!d) return;
      e.preventDefault();
      const w = useLab.getState().walk;
      act.setWalk({ ...w, vx: d.vx, vy: d.vy, wz: d.wz });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  const partDef = PARTS.find((p) => p.key === part) ?? PARTS[0];

  return (
    <>
      <section className="panel">
        <header className="panel-h">
          <h2>Mode</h2>
          <span className="panel-sub">{MODE_INFO[mode]?.label}</span>
        </header>
        <div className="mode-grid" role="radiogroup" aria-label="Mode humanoid">
          {MODES.map(({ m, icon }) => (
            <button key={m} role="radio" aria-checked={mode === m} className={"mode-tile" + (mode === m ? " on" : "")} disabled={off} onClick={() => act.setHumMode(m)}>
              <Icon name={icon} size={18} />
              {MODE_INFO[m].label}
            </button>
          ))}
        </div>
        <p className="panel-note">{MODE_INFO[mode]?.hint}</p>
      </section>

      {mode === "pose" && (
        <section className="panel">
          <header className="panel-h">
            <h2>Sendi per bagian</h2>
            <label className="switch">
              <input type="checkbox" checked={mirror} onChange={(e) => useLab.getState().setMirror(e.target.checked)} />
              <span>Kiri = kanan</span>
            </label>
          </header>
          <div className="part-tabs" role="tablist" aria-label="Bagian badan">
            {PARTS.map((p) => (
              <button key={p.key} role="tab" aria-selected={p.key === part} className={p.key === part ? "on" : ""} onClick={() => useLab.getState().setPart(p.key)}>
                {p.label}
              </button>
            ))}
          </div>
          {partDef.rows.map((row) => (
            <div className={"joint-row" + (row.length === 1 ? " single" : "")} key={row.join("-")}>
              <div className="joint-name">
                {joint(row[0]).name}
                <small>+ = {joint(row[0]).plus}</small>
              </div>
              {row.map((ch) => {
                const j = joint(ch);
                return (
                  <RangeField
                    key={ch}
                    label={j.side === "C" ? `Kanal ${ch}` : `${j.side === "L" ? "Kiri" : "Kanan"} · ch ${ch}`}
                    unit="°"
                    value={joints[ch - 1]}
                    min={j.min}
                    max={j.max}
                    step={1}
                    digits={0}
                    live
                    disabled={off}
                    marks={[0]}
                    onCommit={(v) => act.setJoint(ch, v)}
                  />
                );
              })}
            </div>
          ))}
          <div className="row-between">
            <button className="btn btn-xs btn-quiet" disabled={off} onClick={() => act.resetPart(partDef.rows.flat())}>
              <Icon name="reset" size={13} /> Nolkan {partDef.label.toLowerCase()}
            </button>
            <button className="btn btn-xs btn-quiet" disabled={off} onClick={act.resetAllJoints}>Nolkan semua</button>
          </div>
          <div className="pose-presets">
            <span className="mini-label">Pose cepat</span>
            <div className="chip-row">
              {POSES.map((p) => (
                <button key={p.key} className="chip-btn" disabled={off} onClick={() => act.applyPose(p.joints)}>{p.label}</button>
              ))}
            </div>
          </div>
        </section>
      )}

      {mode === "walk" && (
        <section className="panel">
          <header className="panel-h">
            <h2>Arah jalan</h2>
            <span className="panel-sub">{walkLabel(walk)}</span>
          </header>
          <div className="dpad" role="group" aria-label="Arah jalan">
            {WALK_DIRS.map((d) => {
              const on = walk.vx === d.vx && walk.vy === d.vy && walk.wz === d.wz;
              return (
                <button key={d.key} className={"dpad-btn dpad-" + d.key + (on ? " on" : "")} disabled={off} aria-pressed={on}
                  onClick={() => act.setWalk({ ...walk, vx: d.vx, vy: d.vy, wz: d.wz })} title={d.label}>
                  <span aria-hidden="true">{DIR_GLYPH[d.key]}</span>
                  <small>{d.label}</small>
                </button>
              );
            })}
          </div>
          <p className="panel-note">Keyboard: W/S maju-mundur, A/D geser, Q/E putar, X di tempat. Tombol Idle di panel twin menghentikan robot.</p>
          <RangeField label="Kecepatan langkah" unit="%" value={walk.speed} min={0} max={100} step={5} digits={0} live={sim} disabled={off}
            onCommit={(v) => act.setWalk({ ...useLab.getState().walk, speed: v })} />
          <RangeField label="Tinggi langkah" unit="%" value={walk.step} min={0} max={100} step={5} digits={0} live={sim} disabled={off}
            onCommit={(v) => act.setWalk({ ...useLab.getState().walk, step: v })} />
        </section>
      )}

      {mode === "balance" && (
        <section className="panel">
          <header className="panel-h">
            <h2>Penyeimbang</h2>
            <button className="btn btn-xs btn-quiet" disabled={off} onClick={() => act.setBalance({ ...BALANCE_DEFAULT })}>
              <Icon name="reset" size={13} /> Default
            </button>
          </header>
          <div className="imu-row">
            <div><span>Roll</span><LiveValue get={() => fmt(twinBus.sample.roll, 1) + "°"} /></div>
            <div><span>Pitch</span><LiveValue get={() => fmt(twinBus.sample.pitch, 1) + "°"} /></div>
          </div>
          <RangeField label="Kekakuan (Kp)" hint="koreksi per derajat miring" value={balance.kp} min={0} max={BALANCE_MAX.kp} step={0.1} digits={1} live={sim} disabled={off}
            onCommit={(v) => act.setBalance({ ...useLab.getState().balance, kp: v })} />
          <RangeField label="Integral (Ki)" hint="menghapus miring yang menetap" value={balance.ki} min={0} max={BALANCE_MAX.ki} step={0.05} digits={2} live={sim} disabled={off}
            onCommit={(v) => act.setBalance({ ...useLab.getState().balance, ki: v })} />
          <RangeField label="Redaman (Kd)" hint="meredam goyangan" value={balance.kd} min={0} max={BALANCE_MAX.kd} step={0.05} digits={2} live={sim} disabled={off}
            onCommit={(v) => act.setBalance({ ...useLab.getState().balance, kd: v })} />
          <p className="panel-note">Gain dikirim ke slave humanoid sebagai set_pid dan dipakai pergelangan kaki/pinggul saat Balancing.</p>
        </section>
      )}
    </>
  );
}
