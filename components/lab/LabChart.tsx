"use client";

import { useEffect, useRef } from "react";
import { useStore } from "@/store/store";
import { getRobot, shownY } from "@/lib/robots";
import { engine } from "@/lib/engine";
import { simBuf } from "@/lib/labSim";
import { twinBus } from "@/lib/twinMap";
import { fmt } from "@/lib/format";

// Grafik di panel instrumen (latar gelap, warna tetap): jalur atas = nilai yang
// dikendalikan vs setpoint, jalur bawah = keluaran kendali. Humanoid: roll & pitch.
// Data dari telemetri alat (LIVE) atau dari riwayat simulasi.

const N = 140;
const C = {
  grid: "rgba(220,237,234,.07)",
  zero: "rgba(220,237,234,.18)",
  text: "rgba(220,237,234,.62)",
  sp: "#F2B33D",
  y: "#5FD3C4",
  u: "#8FB3FF",
};

interface Lane {
  title: string;
  min: number;
  max: number;
  series: { data: number[]; color: string; dash?: number[]; label: string; unit: string; digits: number }[];
}

function draw(cv: HTMLCanvasElement, lanes: Lane[]) {
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = "600 11px 'Barlow', system-ui, sans-serif";
  const weights = lanes.length === 2 ? [0.64, 0.36] : [1];
  let y0 = 0;
  lanes.forEach((ln, li) => {
    const lh = h * weights[li];
    const top = y0 + 18;
    const bot = y0 + lh - 6;
    const Y = (v: number) => bot - (bot - top) * Math.max(0, Math.min(1, (v - ln.min) / (ln.max - ln.min || 1)));
    const X = (i: number) => 8 + (i * (w - 16)) / (N - 1);
    // grid
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (let k = 1; k < 6; k++) {
      const x = 8 + (k * (w - 16)) / 6;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bot);
      ctx.stroke();
    }
    if (ln.min < 0 && ln.max > 0) {
      ctx.strokeStyle = C.zero;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(8, Y(0));
      ctx.lineTo(w - 8, Y(0));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // title + legend with current values
    ctx.fillStyle = C.text;
    ctx.textAlign = "left";
    ctx.fillText(ln.title, 8, y0 + 12);
    let lx = w - 8;
    ctx.textAlign = "right";
    for (let k = ln.series.length - 1; k >= 0; k--) {
      const s = ln.series[k];
      const last = s.data.length ? s.data[s.data.length - 1] : NaN;
      const txt = `${s.label} ${isFinite(last) ? fmt(last, s.digits) : "—"}${s.unit}`;
      ctx.fillStyle = s.color;
      ctx.fillText(txt, lx, y0 + 12);
      lx -= ctx.measureText(txt).width + 14;
    }
    // series
    for (const s of ln.series) {
      const d = s.data;
      if (!d.length) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.dash ? 1.6 : 2;
      ctx.lineJoin = "round";
      ctx.setLineDash(s.dash ?? []);
      ctx.beginPath();
      for (let i = 0; i < d.length; i++) {
        const x = X(i + (N - d.length));
        const y = Y(d[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (li < lanes.length - 1) {
      ctx.strokeStyle = C.grid;
      ctx.beginPath();
      ctx.moveTo(0, y0 + lh);
      ctx.lineTo(w, y0 + lh);
      ctx.stroke();
    }
    y0 += lh;
  });
}

export default function LabChart() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 50 || !ref.current) return; // 20 fps cukup untuk data 10 Hz
      last = now;
      const id = useStore.getState().activeId;
      const r = getRobot(id);
      const live = twinBus.id === id && twinBus.source === "live";
      // tujuan Alat tanpa paket: grafik kosong, bukan sisa simulasi
      const none = twinBus.id === id && twinBus.source === "none";
      const empty = { sp: [], y: [], u: [], roll: [], pitch: [] } as typeof simBuf;
      if (r.type === "pid") {
        const b = live ? engine.getPidBuffers(id) : none ? empty : simBuf;
        const show = (a: number[]) => (r.yShift ? a.map((v) => shownY(r, v)) : a);
        const sp = show(b?.sp ?? []);
        const y = show(b?.y ?? []);
        const u = b?.u ?? [];
        draw(ref.current, [
          {
            title: r.yVar.toUpperCase(),
            min: shownY(r, r.yMin),
            max: shownY(r, r.yMax),
            series: [
              { data: sp, color: C.sp, dash: [5, 4], label: "Setpoint", unit: " " + r.yUnit, digits: 1 },
              { data: y, color: C.y, label: "Aktual", unit: " " + r.yUnit, digits: 1 },
            ],
          },
          {
            title: r.uVar.toUpperCase(),
            min: -r.uMax,
            max: r.uMax,
            series: [{ data: u, color: C.u, label: "", unit: " " + r.uUnit, digits: 1 }],
          },
        ]);
      } else {
        const b = live ? engine.getHumBuffers(id) : none ? empty : simBuf;
        draw(ref.current, [
          {
            title: "KEMIRINGAN BADAN (IMU)",
            min: -15,
            max: 15,
            series: [
              { data: b?.roll ?? [], color: C.y, label: "Roll", unit: "°", digits: 1 },
              { data: b?.pitch ?? [], color: C.u, label: "Pitch", unit: "°", digits: 1 },
            ],
          },
        ]);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="inst-chart">
      <canvas ref={ref} aria-label="Grafik respons" role="img" />
    </div>
  );
}
