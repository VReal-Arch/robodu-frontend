"use client";

import { useEffect, useRef } from "react";
import { hm } from "@/lib/hm/engine";
import { DEG2RAD, clamp } from "@/lib/hm/kin";
import { onFrame } from "@/lib/hm/frame";

// Horizon ROLL + kompas YAW 360° + osiloskop roll ideal/aktual, dan 4 bar
// "lapisan" penahan roll (porting updateRollDashboardWidgets).

const N = 120;
const C = {
  bg: "#0B1E1C",
  ring: "#2B4A46",
  sky: "rgba(95,211,196,.2)",
  teal: "#5FD3C4",
  sig: "#F2B33D",
  blue: "#8FB3FF",
  dim: "rgba(220,237,234,.6)",
  grid: "rgba(220,237,234,.16)",
  zone: "rgba(46,158,126,.16)",
  warn: "rgba(242,179,61,.6)",
  ok: "#3FD19E",
};
const sgn = (v: number, d = 1) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d);

export default function RollScope() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const t = useRef<Record<string, HTMLElement | null>>({});
  const ref = (k: string) => (el: HTMLElement | null) => {
    t.current[k] = el;
  };

  useEffect(() => {
    const act = new Array(N).fill(0), ide = new Array(N).fill(0), yaw = new Array(N).fill(0);
    let n = 0;
    const T = t.current;
    const set = (k: string, v: string) => {
      const el = T[k];
      if (el && el.textContent !== v) el.textContent = v;
    };
    const bar = (k: string, pct: number) => {
      const el = T[k];
      if (el) el.style.width = clamp(pct, 0, 100).toFixed(1) + "%";
    };

    return onFrame(({ frame, actR, actY, actQ }) => {
      const idealR = frame.ideal.rollDeg;
      act.push(actR); act.shift();
      ide.push(idealR); ide.shift();
      yaw.push(actY); yaw.shift();
      const sc = canvasRef.current;
      if (!sc || sc.offsetParent === null) return;
      n++;
      const cfg = hm.cfg, st = hm.st;

      if (n % 3 === 0) {
        set("stat", `R ${sgn(actR)}° · Y ${sgn(actY)}°`);
        set("quat", `q [w x y z] = [${actQ[0].toFixed(3)}, ${sgn(actQ[1], 3)}, ${sgn(actQ[2], 3)}, ${sgn(actQ[3], 3)}]`);
        const out9 = (st.ch[9] - 80.0) / (cfg.hipRollDirL * cfg.rollDir);
        const out10 = -((st.ch[10] - 85.0) / (cfg.hipRollDirR * cfg.rollDir));
        const diffZ = 0.5 * ((st.pose.footL.z || 0) - (st.pose.footR.z || 0));
        const ank = 0.5 * ((85 - st.ch[1]) / (cfg.ankleRollDirL * -cfg.rollDir) + (87 - st.ch[2]) / -cfg.rollDir);
        const body = st.pose.bodyRollDeg || -idealR;
        set("v1", `${sgn(out9)}° / ${sgn(out10)}°`);
        set("v2", `${sgn(diffZ)} mm`);
        set("v3", `${sgn(ank)}°`);
        set("v4", `${sgn(body)}°`);
        bar("b1", (Math.max(0, 0.5 * (out9 + out10)) / 20) * 100);
        bar("b2", 50 + (diffZ / 11.5) * 50);
        bar("b3", 50 + (ank / 16) * 50);
        bar("b4", 50 + (body / 11.5) * 50);
      }

      // kanvas mengikuti lebar CSS
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = sc.clientWidth, H = sc.clientHeight;
      if (sc.width !== Math.round(W * dpr) || sc.height !== Math.round(H * dpr)) {
        sc.width = Math.round(W * dpr);
        sc.height = Math.round(H * dpr);
      }
      const ctx = sc.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const cy = H / 2, rad = Math.min(34, H / 2 - 8);

      // 1. horizon roll
      const cx = rad + 6;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = C.bg;
      ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      ctx.translate(cx, cy);
      ctx.rotate(actR * DEG2RAD);
      ctx.fillStyle = C.sky;
      ctx.fillRect(-rad * 1.5, 0, rad * 3, rad * 1.5);
      ctx.strokeStyle = C.teal;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-rad, 0);
      ctx.lineTo(rad, 0);
      ctx.stroke();
      ctx.strokeStyle = C.sig;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.moveTo(-15, -12);
      ctx.lineTo(15, -12);
      ctx.moveTo(0, -16);
      ctx.lineTo(0, 10);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = Math.abs(actR) > cfg.rec_trig_r ? C.sig : C.ring;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = C.dim;
      ctx.font = "600 9px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("ROLL", cx, H - 2);

      // 2. kompas yaw (0° = depan di atas, +yaw = putar kiri)
      const cxY = cx + rad * 2 + 10;
      ctx.fillStyle = C.bg;
      ctx.beginPath();
      ctx.arc(cxY, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = C.ring;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI * 0.25 - Math.PI * 0.5;
        const rIn = k % 2 === 0 ? rad - 6 : rad - 3.5;
        ctx.strokeStyle = k === 0 ? C.ok : C.dim;
        ctx.lineWidth = k === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(cxY + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
        ctx.lineTo(cxY + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(cxY, cy);
      ctx.rotate(-actY * DEG2RAD);
      ctx.strokeStyle = C.teal;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-13, 0);
      ctx.lineTo(13, 0);
      ctx.stroke();
      ctx.fillStyle = C.blue;
      ctx.beginPath();
      ctx.moveTo(0, -rad + 6);
      ctx.lineTo(-5.5, 4);
      ctx.lineTo(0, 0);
      ctx.lineTo(5.5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = C.dim;
      ctx.fillText("YAW", cxY, H - 2);

      // 3. osiloskop: roll ideal (kuning) & aktual (teal), yaw/4 (biru)
      const gx0 = cxY + rad + 12, gw = W - gx0 - 4, mid = H / 2, maxDeg = 28;
      if (gw < 40) return;
      const yOf = (d: number) => clamp(mid - (d / maxDeg) * (H * 0.44), 4, H - 4);
      const t1 = yOf(cfg.roll_db), b1 = yOf(-cfg.roll_db);
      ctx.fillStyle = C.zone;
      ctx.fillRect(gx0, t1, gw, b1 - t1);
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx0, mid);
      ctx.lineTo(gx0 + gw, mid);
      ctx.stroke();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = C.warn;
      ctx.beginPath();
      ctx.moveTo(gx0, yOf(cfg.rec_trig_r));
      ctx.lineTo(gx0 + gw, yOf(cfg.rec_trig_r));
      ctx.moveTo(gx0, yOf(-cfg.rec_trig_r));
      ctx.lineTo(gx0 + gw, yOf(-cfg.rec_trig_r));
      ctx.stroke();
      ctx.setLineDash([]);
      const plot = (arr: number[], color: string, w: number, scale = 1) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let i = 0; i < arr.length; i++) {
          const x = gx0 + (i / (arr.length - 1)) * gw, y = yOf(arr[i] * scale);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      plot(yaw, C.blue, 1.3, 0.25);
      plot(ide, C.sig, 1.5);
      plot(act, C.teal, 2);
    });
  }, []);

  return (
    <div className="hm-scope">
      <div className="hm-scope-h">
        <b>Horizon roll · kompas yaw</b>
        <span ref={ref("stat")} className="mono">R +0.0° · Y +0.0°</span>
      </div>
      <div ref={ref("quat")} className="hm-scope-q mono">q [w x y z] = [1.000, +0.000, +0.000, +0.000]</div>
      <canvas ref={canvasRef} className="hm-scope-c" aria-label="Grafik roll ideal (kuning), roll aktual (teal) dan yaw (biru) 2 detik terakhir" />
      <div className="hm-scope-legend" aria-hidden>
        <span><i style={{ background: C.sig }} />ideal</span>
        <span><i style={{ background: C.teal }} />aktual</span>
        <span><i style={{ background: C.blue }} />yaw ÷ 4</span>
        <span><i className="zone" />zona diam roll</span>
      </div>
      <div className="hm-effort">
        {[
          ["1", "Buka keluar Ch9 / Ch10", "v1", "b1"],
          ["2", "Beda lutut kiri-kanan", "v2", "b2"],
          ["3", "Ankle roll Ch1 / Ch2", "v3", "b3"],
          ["4", "Counter-lean badan", "v4", "b4"],
        ].map(([no, label, v, b]) => (
          <div key={no}>
            <div className="hm-effort-h">
              <span>{no} · {label}</span>
              <span ref={ref(v)} className="mono">0</span>
            </div>
            <div className="hm-effort-bar"><i ref={ref(b)} data-l={no} /></div>
          </div>
        ))}
      </div>
    </div>
  );
}
