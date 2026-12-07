"use client";

import { useStore } from "@/store/store";
import { getRobot, shownY } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { fmt } from "@/lib/format";
import ChartsPanel from "@/components/ChartsPanel";
import ActivityLog from "@/components/ActivityLog";
import LiveValue from "@/components/LiveValue";
import Icon from "@/components/Icon";
import KitBar from "@/components/lab/KitBar";
import { GAIT_CODES, MODE_INFO } from "@/lib/humanoid";

export default function DataPage() {
  const activeId = useStore((s) => s.activeId);
  const ctrl = useStore((s) => s.controls[s.activeId]);
  const robot = getRobot(activeId);
  const isPid = robot.type === "pid";

  return (
    <div className="fade-up">
      <KitBar compact />
      <div className="stat-row">
        <div className="stat-card">
          <div className="stat-icon"><Icon name="target" size={20} /></div>
          <div className="stat-label">{isPid ? robot.yVar : "Roll"}</div>
          <div className="stat-value">
            <LiveValue
              get={() => {
                const t = engine.telemetry(activeId) as { actual?: number; roll?: number };
                return fmt(isPid ? shownY(robot, t.actual ?? 0) : t.roll ?? 0);
              }}
            />
          </div>
          <div className="stat-sub">{isPid ? "setpoint " + fmt(shownY(robot, ctrl.setpoint)) : "tilt"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon"><Icon name="trend" size={20} /></div>
          <div className="stat-label">{isPid ? "Error" : "Mode"}</div>
          <div className="stat-value">
            <LiveValue
              get={() => {
                const t = engine.telemetry(activeId);
                if (isPid) return fmt(ctrl.setpoint - (t.actual ?? 0));
                const g = GAIT_CODES[Math.max(0, Math.min(4, Math.round(t.output)))];
                return MODE_INFO[g]?.label ?? "—";
              }}
            />
          </div>
          <div className="stat-sub">{isPid ? "setpoint − aktual" : "dari telemetri"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon"><Icon name="sliders" size={20} /></div>
          <div className="stat-label">{isPid ? robot.uVar : "Pitch"}</div>
          <div className="stat-value">
            <LiveValue
              get={() => {
                const t = engine.telemetry(activeId) as { output?: number; pitch?: number };
                return fmt(isPid ? t.output ?? 0 : t.pitch ?? 0);
              }}
            />
          </div>
          <div className="stat-sub">{isPid ? robot.uUnit : "°"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-icon"><Icon name="pulse" size={20} /></div>
          <div className="stat-label">{isPid ? "PID" : "Gain penyeimbang"}</div>
          <div className="stat-value stat-value-text stat-value-mono">
            {`${fmt(ctrl.pid.kp)} / ${fmt(ctrl.pid.ki, 2)} / ${fmt(ctrl.pid.kd)}`}
          </div>
          <div className="stat-sub">Kp / Ki / Kd</div>
        </div>
      </div>

      <ChartsPanel height={150} />

      <div className="card mt-18">
        <div className="card-title">Log Aktivitas</div>
        <ActivityLog max={8} />
      </div>
    </div>
  );
}
