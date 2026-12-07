"use client";

import { useState } from "react";
import { useStore, canControl } from "@/store/store";
import { useLab } from "@/store/lab";
import { getRobot, shownY, deviceY } from "@/lib/robots";
import { fmt } from "@/lib/format";
import type { PID } from "@/lib/types";
import * as act from "@/lib/labActions";
import RangeField from "@/components/ui/RangeField";
import HomingPanel from "@/components/HomingPanel";
import InputModeSelector from "@/components/InputModeSelector";
import Joystick from "@/components/Joystick";
import Icon from "@/components/Icon";

const GAIN_ROWS: { key: keyof PID; label: string; hint: string; step: number; digits: number }[] = [
  { key: "kp", label: "Kp", hint: "proporsional", step: 0.1, digits: 2 },
  { key: "ki", label: "Ki", hint: "integral", step: 0.01, digits: 2 },
  { key: "kd", label: "Kd", hint: "derivatif", step: 0.05, digits: 2 },
];

export default function PidPanel() {
  const activeId = useStore((s) => s.activeId);
  const ctrl = useStore((s) => s.controls[s.activeId]);
  const ok = useStore((s) => canControl(s));
  const presets = useStore((s) => s.presets);
  const savePreset = useStore((s) => s.savePreset);
  const deletePreset = useStore((s) => s.deletePreset);
  const target = useLab((s) => s.target);
  const simSp = useLab((s) => s.simSp);
  const simPid = useLab((s) => s.simPid);
  const inputMode = useStore((s) => s.inputMode);
  const [name, setName] = useState("");
  const robot = getRobot(activeId);
  if (robot.type !== "pid") return null;

  const sim = target === "sim";
  const off = !sim && !ok;
  const sp = sim ? simSp : ctrl.setpoint;
  const pid = sim ? simPid : ctrl.pid;
  const mine = presets.filter((p) => p.robotId === activeId);
  const isDefault = GAIN_ROWS.every((r) => Math.abs(pid[r.key] - robot.pidDef[r.key]) < 1e-9);
  // Angka di panel = angka tampilan; alat tetap menerima nilai aslinya (deviceY).
  // Kit dengan yShift (Ball & Beam) menampilkan seluruh bilah di slider.
  const show = (v: number) => shownY(robot, v);
  const fullBeam = robot.yShift !== undefined;

  return (
    <>
      {!sim && <HomingPanel />}

      <section className="panel">
        <header className="panel-h">
          <h2>Setpoint</h2>
          <span className="panel-sub">{robot.yVar}</span>
        </header>
        <RangeField
          label="Target"
          unit={robot.yUnit}
          value={show(sp)}
          min={show(fullBeam ? robot.yMin : robot.setMin)}
          max={show(fullBeam ? robot.yMax : robot.setMax)}
          lo={show(robot.setMin)}
          hi={show(robot.setMax)}
          step={robot.setStep / 2}
          live={sim}
          disabled={off}
          marks={[show(0)]}
          onCommit={(v) => act.setSetpoint(deviceY(robot, v))}
        />
        <div className="chip-row">
          {[robot.setMin / 2, 0, robot.setMax / 2].map((v) => (
            <button key={v} className={"chip-btn" + (Math.abs(sp - v) < 1e-9 ? " on" : "")} disabled={off} onClick={() => act.setSetpoint(v)} title={v === 0 ? "Tengah" : undefined}>
              {fmt(show(v), Number.isInteger(show(v)) ? 0 : 1)} {robot.yUnit}
            </button>
          ))}
          <button className="chip-btn" disabled={off} onClick={() => act.setSetpoint(sp - robot.setStep)} aria-label="Kurangi setpoint">−{robot.setStep}</button>
          <button className="chip-btn" disabled={off} onClick={() => act.setSetpoint(sp + robot.setStep)} aria-label="Tambah setpoint">+{robot.setStep}</button>
        </div>
        {fullBeam && (
          <p className="panel-note">
            Diukur dari ujung sensor (0) sampai ujung seberang ({fmt(robot.yMax - robot.yMin, 0)} {robot.yUnit}). Bagian abu-abu di
            ujung tidak bisa dicapai pusat bola.
          </p>
        )}
        {!sim && (
          <details className="more">
            <summary>Masukan setpoint lain (keyboard, gamepad)</summary>
            <InputModeSelector label="Sumber setpoint" />
            {inputMode === "analog" && <Joystick />}
          </details>
        )}
      </section>

      <section className="panel">
        <header className="panel-h">
          <h2>Gain PID</h2>
          <button className="btn btn-xs btn-quiet" disabled={off || isDefault} onClick={act.resetGains} title={`Kp ${robot.pidDef.kp} · Ki ${robot.pidDef.ki} · Kd ${robot.pidDef.kd}`}>
            <Icon name="reset" size={13} /> Default firmware
          </button>
        </header>
        {GAIN_ROWS.map((r) => (
          <RangeField
            key={r.key}
            label={r.label}
            hint={r.hint}
            value={pid[r.key]}
            min={0}
            max={robot.pidMax[r.key]}
            step={r.step}
            digits={r.digits}
            live={sim}
            disabled={off}
            marks={[robot.pidDef[r.key]]}
            onCommit={(v) => act.setGains({ ...pid, [r.key]: v })}
          />
        ))}
        <p className="panel-note">
          {sim
            ? "Simulasi memakai hukum kendali firmware. Garis kecil di slider = nilai default firmware."
            : "Nilai dikirim saat slider dilepas. Garis kecil di slider = nilai default firmware."}
        </p>

        <div className="presets">
          <div className="preset-add">
            <input
              placeholder="Nama preset"
              value={name}
              maxLength={28}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  savePreset(name.trim() || "Tuning " + (mine.length + 1));
                  setName("");
                }
              }}
            />
            <button
              className="btn btn-sm btn-quiet"
              onClick={() => {
                savePreset(name.trim() || "Tuning " + (mine.length + 1));
                setName("");
              }}
              title="Simpan gain yang dikirim ke alat sebagai preset"
              disabled={sim}
            >
              <Icon name="save" size={14} /> Simpan
            </button>
          </div>
          {mine.map((p) => (
            <div className="preset" key={p.id}>
              <button className="preset-apply" disabled={off} onClick={() => act.setGains(p.pid)} title="Terapkan">
                <b>{p.name}</b>
                <span>Kp {fmt(p.pid.kp, 2)} · Ki {fmt(p.pid.ki, 2)} · Kd {fmt(p.pid.kd, 2)}</span>
              </button>
              <button className="icon-btn" onClick={() => deletePreset(p.id)} aria-label={"Hapus preset " + p.name}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
