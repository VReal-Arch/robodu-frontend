"use client";

import { PARAM, type TwinSample, type TwinFamily } from "@/lib/twinSim";
import { beamFromMotor } from "@/lib/bbLinkage";

// Tampilan 2D (skema) tiap kit, viewBox 600 x 300. Dipakai saat tampilan 2D
// dipilih atau WebGL tidak tersedia.

const D2R = Math.PI / 180;

function BallBeamView({ s, sp }: { s: TwinSample; sp: number }) {
  const pxPerCm = 16;
  const half = PARAM.ball_beam.halfBeamCm * pxPerCm;
  // output = sudut motor; bilah positif = sisi sensor (kiri) turun, bola ke sensor
  const ang = -beamFromMotor(s.output);
  const ballX = s.actual * pxPerCm;
  return (
    <g>
      <rect x={290} y={200} width={20} height={70} fill="var(--t3)" />
      <rect x={200} y={268} width={200} height={10} fill="var(--t3)" />
      <g transform={`translate(300 200) rotate(${ang})`}>
        <rect x={-half - 20} y={-6} width={2 * half + 40} height={12} fill="var(--t2)" />
        <rect x={-half - 40} y={-22} width={22} height={22} fill="var(--blue)" />
        <text x={-half - 29} y={-28} textAnchor="middle" className="twin-tag">ToF</text>
        <text x={-half} y={24} textAnchor="middle" className="twin-tag">0</text>
        <text x={half} y={24} textAnchor="middle" className="twin-tag">{2 * PARAM.ball_beam.halfBeamCm} cm</text>
        <line x1={sp * pxPerCm} x2={sp * pxPerCm} y1={-34} y2={-8} stroke="var(--sig)" strokeWidth={2} strokeDasharray="4 3" />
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
                stroke="var(--sig)" strokeWidth={4} markerEnd="url(#twin-arrow)"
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


export default function TwinSvg({ family, s, sp, running, t, gait, label }: {
  family: TwinFamily; s: TwinSample; sp: number; running: boolean; t: number; gait: string; label: string;
}) {
  return (
    <svg className="twin-svg" viewBox="0 0 600 300" role="img" aria-label={label}>
      <defs>
        <marker id="twin-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--sig)" />
        </marker>
      </defs>
      {family === "ball_beam" && <BallBeamView s={s} sp={sp} />}
      {family === "bi_rotor" && <BiRotorView s={s} running={running} t={t} />}
      {family === "lin_pend" && <LinPendView s={s} />}
      {family === "rot_pend" && <RotPendView s={s} />}
      {family === "humanoid" && <HumanoidView s={s} gait={gait} t={t} />}
    </svg>
  );
}
