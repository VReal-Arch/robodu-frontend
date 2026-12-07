"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { hm } from "@/lib/hm/engine";
import { SERVO_HOME, SERVO_META, SERVO_SAFE_MAX, SERVO_SAFE_MIN } from "@/lib/hm/kin";
import { BAL_SLIDERS, GAIT_SLIDERS, IMU_SLIDERS, ROLL_SLIDERS, decimalsOf, type HmSlider } from "@/lib/hm/sliders";
import { useHmTick, useHmVersion } from "@/lib/hm/useHm";
import RangeField from "@/components/ui/RangeField";
import RollScope from "./RollScope";

type TabKey = "roll" | "gait" | "bal" | "imu" | "servo" | "log";
const TABS: { k: TabKey; label: string }[] = [
  { k: "roll", label: "Roll" },
  { k: "gait", label: "Jalan" },
  { k: "bal", label: "Pitch · Tier 3" },
  { k: "imu", label: "IMU · Slop" },
  { k: "servo", label: "13 Servo" },
  { k: "log", label: "Monitor" },
];

type Tone = "go" | "sig" | "stop" | "quiet" | "ink";

/** Satu tombol perintah robto_v3. Perintah Serial-nya ditampilkan kecil supaya mudah dipelajari. */
function Cmd({ cmd, children, tone = "quiet", wide, disabled, title }: { cmd: string; children: ReactNode; tone?: Tone; wide?: boolean; disabled?: boolean; title?: string }) {
  return (
    <button type="button" className={`hm-btn hm-${tone}${wide ? " wide" : ""}`} disabled={disabled} title={title} onClick={() => void hm.send(cmd)}>
      <span>{children}</span>
      <code>{cmd}</code>
    </button>
  );
}

function Toggle({ on, label, onClick, disabled, title, code }: { on: boolean; label: string; onClick: () => void; disabled?: boolean; title?: string; code?: string }) {
  return (
    <button type="button" className={"hm-btn hm-toggle" + (on ? " on" : "")} aria-pressed={on} disabled={disabled} title={title} onClick={onClick}>
      <span>
        <i className="hm-led" aria-hidden />
        {label}: <b>{on ? "ON" : "OFF"}</b>
      </span>
      {code && <code>{code}</code>}
    </button>
  );
}

function Card({ title, note, children, aside }: { title: string; note?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="hm-card">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
      {note && <p className="hm-note">{note}</p>}
    </section>
  );
}

function Sliders({ items, disabled }: { items: HmSlider[]; disabled: boolean }) {
  useHmVersion();
  return (
    <div className="hm-sliders">
      {items.map((it) => {
        const d = decimalsOf(it.step);
        return (
          <div className="hm-slider" key={it.key + (it.cmd ?? "")}>
            <RangeField
              label={it.label}
              hint={it.cmd ?? "hanya web"}
              unit={it.unit}
              value={hm.cfg[it.key] as number}
              min={it.min}
              max={it.max}
              step={it.step}
              digits={d}
              live
              disabled={disabled && !!it.cmd}
              onCommit={(v) => hm.tune(it.key, v, it.cmd, d)}
            />
            <p className="hm-desc">{it.desc}</p>
          </div>
        );
      })}
    </div>
  );
}

function HilButton({ big }: { big?: boolean }) {
  const on = hm.st.hil;
  return (
    <button type="button" className={"hm-btn hm-hil" + (on ? " on" : "") + (big ? " wide" : "")} aria-pressed={on} onClick={() => hm.setHil(!on, true)}>
      <span>
        <i className="hm-led" aria-hidden />
        HIL: IMU robot → simulasi ideal <b>{on ? "ON" : "OFF"}</b>
      </span>
      {big && <small>Servo robot diam; kemiringan IMU fisik menggerakkan robot kuning.</small>}
    </button>
  );
}

function Disturb({ which, disabled }: { which: ("p" | "r" | "y")[]; disabled: boolean }) {
  useHmVersion();
  const st = hm.st;
  const set = (k: "p" | "r" | "y", v: number) =>
    hm.setDisturb(k === "p" ? v : st.simDisturbPitch, k === "r" ? v : st.simDisturbRoll, k === "y" ? v : st.simDisturbYaw);
  const meta = {
    p: { label: "Dorong pitch", hint: "+ depan / − belakang", min: -30, max: 30, step: 0.5, v: st.simDisturbPitch },
    r: { label: "Dorong roll", hint: "+ kanan / − kiri", min: -30, max: 30, step: 0.5, v: st.simDisturbRoll },
    y: { label: "Putar yaw", hint: "+ kiri / − kanan", min: -180, max: 180, step: 1, v: st.simDisturbYaw },
  };
  return (
    <div className="hm-sliders">
      {which.map((k) => (
        <div className="hm-slider hm-disturb" key={k}>
          <RangeField label={meta[k].label} hint={meta[k].hint} unit="°" value={meta[k].v} min={meta[k].min} max={meta[k].max} step={meta[k].step} digits={k === "y" ? 0 : 1} live marks={[0]} disabled={disabled} onCommit={(v) => set(k, v)} />
          <button type="button" className="hm-zero" disabled={disabled || meta[k].v === 0} onClick={() => set(k, 0)}>0°</button>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------- tab
function TabRoll({ dis }: { dis: boolean }) {
  useHmVersion();
  return (
    <>
      <RollScope />
      <Card title="Uji stabilisasi samping (roll)">
        <Cmd cmd="test_hout" tone="go" wide disabled={dis} title="Kedua paha harus membuka keluar membentuk /\">Uji buka keluar servo 9 & 10</Cmd>
        <div className="hm-grid2">
          <Cmd cmd="balance" tone="go" disabled={dis}>Mode BALANCE</Cmd>
          <HilButton />
          <Cmd cmd="test_bal_l" disabled={dis}>Uji miring kiri (−12°)</Cmd>
          <Cmd cmd="test_bal_r" disabled={dis}>Uji miring kanan (+12°)</Cmd>
          <Cmd cmd="test_rec_l" tone="sig" disabled={dis}>Langkah samping kiri</Cmd>
          <Cmd cmd="test_rec_r" tone="sig" disabled={dis}>Langkah samping kanan</Cmd>
        </div>
        <details className="hm-more">
          <summary>Arah servo & IMU</summary>
          <div className="hm-grid2">
            <Cmd cmd="inv_hiproll" disabled={dis}>Balik servo 9</Cmd>
            <Cmd cmd="inv_hiproll_r" disabled={dis}>Balik servo 10</Cmd>
            <Cmd cmd="yaw_zero" disabled={dis}>Tare nol yaw</Cmd>
            <Cmd cmd="inv_imu_y" disabled={dis}>Balik IMU yaw</Cmd>
            <Cmd cmd="inv_imu_r" disabled={dis}>Balik IMU roll</Cmd>
            <Toggle on={hm.st.yawHeadTrack} label="Kepala lawan yaw" code="yaw_head" disabled={dis} onClick={() => void hm.send("yaw_head")} />
          </div>
        </details>
      </Card>
      <Card title="Uji dorong" note="Di simulasi, slider ini memiringkan robot. Di alat, nilainya dikirim sebagai imu_sim (IMU palsu) ke robot.">
        <Disturb which={["r", "y"]} disabled={dis} />
      </Card>
      <Card title="Tuning roll">
        <Sliders items={ROLL_SLIDERS} disabled={dis} />
      </Card>
    </>
  );
}

function TabGait({ dis }: { dis: boolean }) {
  return (
    <>
      <Card title="Gerak jalan" note="WALK_RL menunggu IMU tenang (imu_wait) di antara langkah. STOP / HOME selalu bisa ditekan.">
        <div className="hm-grid3">
          <Cmd cmd="walk_rl" tone="go" disabled={dis}>Walk RL</Cmd>
          <Cmd cmd="rl" disabled={dis}>1 pasang langkah</Cmd>
          <Cmd cmd="walk" disabled={dis}>Walk terus</Cmd>
          <Cmd cmd="step" disabled={dis}>Step 1×</Cmd>
          <Cmd cmd="march" disabled={dis}>March di tempat</Cmd>
          <Cmd cmd="home" tone="stop">Home / stop</Cmd>
        </div>
      </Card>
      <Card title="Uji per fase" note="R1 geser CoM · R2 angkat · R3 ayun · R4 mendarat · R5 kembali ke tengah. L sama untuk kaki kiri.">
        <div className="hm-phases">
          {[1, 2, 3, 4, 5].map((i) => (
            <Cmd key={"r" + i} cmd={"r" + i} disabled={dis}>R{i}</Cmd>
          ))}
          <Cmd cmd="r12345" tone="sig" disabled={dis}>R1–5</Cmd>
          {[1, 2, 3, 4, 5].map((i) => (
            <Cmd key={"l" + i} cmd={"l" + i} disabled={dis}>L{i}</Cmd>
          ))}
          <Cmd cmd="l12345" tone="sig" disabled={dis}>L1–5</Cmd>
        </div>
      </Card>
      <Card title="Tuning langkah">
        <Sliders items={GAIT_SLIDERS} disabled={dis} />
      </Card>
    </>
  );
}

function TabBal({ dis }: { dis: boolean }) {
  useHmVersion();
  const c = hm.cfg;
  return (
    <>
      <Card title="Deteksi IMU & langkah penyelamatan (Tier 3)">
        <HilButton big />
        <div className="hm-grid2">
          <Cmd cmd="balance" tone="go" disabled={dis}>Mode BALANCE</Cmd>
          <Cmd cmd="balance_cp" tone="go" disabled={dis}>Mode BALANCE_CP</Cmd>
          <Cmd cmd="test_rec_f" tone="sig" disabled={dis}>Uji Tier 3 maju</Cmd>
          <Cmd cmd="test_rec_b" tone="sig" disabled={dis}>Uji Tier 3 mundur</Cmd>
          <Toggle on={c.autostep} label="Langkah otomatis" code="autostep" disabled={dis} onClick={() => void hm.send("autostep")} />
          <Cmd cmd="inv_step" disabled={dis}>Balik arah Tier 3</Cmd>
          <Cmd cmd="imu_zero" disabled={dis}>Tare nol IMU</Cmd>
          <Cmd cmd="imu_scan" disabled={dis}>Scan I2C</Cmd>
        </div>
      </Card>
      <Card
        title="Uji dorongan / miring IMU"
        aside={
          <button type="button" className="hm-zero" disabled={dis} onClick={() => hm.setDisturb(0, 0, 0)}>
            Reset 0°
          </button>
        }
      >
        <Disturb which={["p", "r", "y"]} disabled={dis} />
      </Card>
      <Card title="Tuning pitch & Tier 3">
        <Sliders items={BAL_SLIDERS} disabled={dis} />
      </Card>
    </>
  );
}

function TabImu({ dis }: { dis: boolean }) {
  useHmVersion();
  const c = hm.cfg;
  return (
    <>
      <Card title="Gerbang IMU konstan & backlash" note="Perubahan di bawah langsung dikirim ke robot (imu_hold, imu_tol, bl_roll, bl_pitch, sag), juga saat robot sedang berjalan.">
        <div className="hm-grid2">
          <Toggle on={c.imu_wait} label={`Tunggu IMU ${(c.imu_hold / 1000).toFixed(1)} s`} code="imu_wait" disabled={dis} onClick={() => void hm.send("imu_wait")} />
          <Toggle on={c.backlashEnabled} label="Kompensasi backlash" code={c.backlashEnabled ? "bl_off" : "bl_on"} disabled={dis} onClick={() => void hm.send(c.backlashEnabled ? "bl_off" : "bl_on")} />
          <Cmd cmd="imu_imuplus" disabled={dis}>IMUPLUS (6-DOF)</Cmd>
          <Cmd cmd="imu_ndof" disabled={dis}>NDOF (9-DOF, kompas)</Cmd>
        </div>
      </Card>
      <Card title="Tuning IMU & slop">
        <Sliders items={IMU_SLIDERS} disabled={dis} />
      </Card>
    </>
  );
}

function TabServo({ dis }: { dis: boolean }) {
  useHmTick(100);
  return (
    <>
      <Card title="Kendali langsung 13 servo" aside={<Cmd cmd="home" tone="sig" disabled={dis}>Reset HOME</Cmd>} note={'Geser slider = kirim "CH SUDUT" ke robot. Ch3/Ch4 memakai bracket ankle +1 cm.'}>
        <div className="hm-sliders hm-servos">
          {SERVO_META.slice(1).map((m) => {
            const ch = m!.ch;
            return (
              <div className={"hm-slider" + (ch === 3 || ch === 4 ? " plus1" : "")} key={ch}>
                <RangeField
                  label={`Ch${ch} · ${m!.name}`}
                  hint={`home ${SERVO_HOME[ch]}°`}
                  unit="°"
                  value={Math.round(hm.st.ch[ch] * 10) / 10}
                  min={SERVO_SAFE_MIN[ch]}
                  max={SERVO_SAFE_MAX[ch]}
                  step={1}
                  digits={1}
                  live
                  marks={[SERVO_HOME[ch]]}
                  disabled={dis}
                  onCommit={(v) => hm.setServo(ch, v)}
                />
              </div>
            );
          })}
        </div>
      </Card>
    </>
  );
}

function TabLog({ dis }: { dis: boolean }) {
  useHmVersion();
  const boxRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [text, setText] = useState("");
  const hist = useRef<string[]>([]);
  const hi = useRef(-1);
  const lines = hm.log.slice(-400);
  const lastId = lines.length ? lines[lines.length - 1].id : 0;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  const submit = () => {
    const v = text.trim();
    if (!v) return;
    hist.current = [v, ...hist.current.filter((x) => x !== v)].slice(0, 30);
    hi.current = -1;
    void hm.send(v);
    setText("");
  };

  return (
    <div className="hm-log-wrap">
      <div className="hm-log-bar">
        <b>Serial robot</b>
        <span className="hm-log-src">{hm.source === "sim" ? "simulasi" : hm.source === "usb" ? "USB 115200" : "lewat Master Board"}</span>
        <div className="hm-log-actions">
          {["status", "help", "radio", "tel_cfg"].map((c) => (
            <button key={c} type="button" className="hm-chip-btn" disabled={dis} onClick={() => void hm.send(c)}>
              {c}
            </button>
          ))}
          <button type="button" className="hm-chip-btn" onClick={() => hm.clearLog()}>Bersihkan</button>
        </div>
      </div>
      <div
        className="hm-log"
        ref={boxRef}
        role="log"
        aria-live="off"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {lines.length === 0 && <div className="hm-log-empty">Belum ada keluaran. Ketik perintah robto_v3 di bawah, misalnya <code>status</code>.</div>}
        {lines.map((l) => (
          <div key={l.id} className={"hm-ll hm-ll-" + l.kind}>
            {l.text}
          </div>
        ))}
      </div>
      <form
        className="hm-log-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          value={text}
          disabled={dis}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              const h = hist.current;
              if (!h.length) return;
              e.preventDefault();
              hi.current = Math.max(-1, Math.min(h.length - 1, hi.current + (e.key === "ArrowUp" ? 1 : -1)));
              setText(hi.current < 0 ? "" : h[hi.current]);
            }
          }}
          placeholder="walk_rl, kp_r 2.4, comback 7, imu_cal, 5 120 …"
          aria-label="Perintah Serial robto_v3"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          maxLength={120}
        />
        <button type="submit" className="btn btn-sm btn-primary" disabled={dis || !text.trim()}>Kirim</button>
      </form>
    </div>
  );
}

/** Panel kanan: 6 tab seperti simulasi_urdf_irl.html. */
export default function HmDock({ locked, lockNotice }: { locked: boolean; lockNotice?: ReactNode }) {
  const [tab, setTab] = useState<TabKey>("roll");
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const saved = sessionStorage.getItem("hm-tab") as TabKey | null;
    if (saved && TABS.some((t) => t.k === saved)) setTab(saved);
  }, []);
  const pick = (k: TabKey) => {
    setTab(k);
    sessionStorage.setItem("hm-tab", k);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = TABS.findIndex((t) => t.k === tab);
    const n = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].k;
    pick(n);
    tabsRef.current?.querySelector<HTMLButtonElement>(`[data-k="${n}"]`)?.focus();
  };

  return (
    <aside className="hm-dock" aria-label="Kendali humanoid">
      <div className="hm-tabs" role="tablist" aria-label="Bagian kendali" ref={tabsRef} onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t.k}
            data-k={t.k}
            role="tab"
            id={"hm-tab-" + t.k}
            aria-selected={tab === t.k}
            aria-controls={"hm-pane-" + t.k}
            tabIndex={tab === t.k ? 0 : -1}
            className={tab === t.k ? "on" : ""}
            onClick={() => pick(t.k)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className={"hm-pane" + (tab === "log" ? " hm-pane-log" : "")} role="tabpanel" id={"hm-pane-" + tab} aria-labelledby={"hm-tab-" + tab}>
        {lockNotice}
        {tab === "roll" && <TabRoll dis={locked} />}
        {tab === "gait" && <TabGait dis={locked} />}
        {tab === "bal" && <TabBal dis={locked} />}
        {tab === "imu" && <TabImu dis={locked} />}
        {tab === "servo" && <TabServo dis={locked} />}
        {tab === "log" && <TabLog dis={locked} />}
      </div>
    </aside>
  );
}
