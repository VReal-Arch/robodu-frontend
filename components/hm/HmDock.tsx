"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { hm } from "@/lib/hm/engine";
import { SERVO_HOME, SERVO_META, SERVO_SAFE_MAX, SERVO_SAFE_MIN } from "@/lib/hm/kin";
import { GAIT_SLIDERS, IMU_GATE_SLIDERS, PID_PITCH, PID_ROLL, ROLL_SLIDERS, decimalsOf, type HmSlider } from "@/lib/hm/sliders";
import { useHmTick, useHmVersion } from "@/lib/hm/useHm";
import { onFrame } from "@/lib/hm/frame";
import { HM_FLAG } from "@/lib/hm/engine";
import RangeField from "@/components/ui/RangeField";
import RollScope from "./RollScope";

type TabKey = "main" | "gait" | "imu" | "servo" | "log";
const TABS: { k: TabKey; label: string }[] = [
  { k: "main", label: "Utama" },
  { k: "gait", label: "Jalan" },
  { k: "imu", label: "IMU" },
  { k: "servo", label: "13 Servo" },
  { k: "log", label: "Monitor" },
];

type Tone = "go" | "sig" | "stop" | "quiet" | "ink";

/** Satu tombol perintah robto_v3. Perintah Serial-nya ditampilkan kecil supaya mudah dipelajari. */
function Cmd({ cmd, children, tone = "quiet", wide, big, active, disabled, title }: { cmd: string; children: ReactNode; tone?: Tone; wide?: boolean; big?: boolean; active?: boolean; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      className={`hm-btn hm-${tone}${wide ? " wide" : ""}${big ? " big" : ""}${active ? " on" : ""}`}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      title={title}
      onClick={() => void hm.send(cmd)}
    >
      <span>
        {active !== undefined && <i className="hm-led" aria-hidden />}
        {children}
      </span>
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
/** Blok PID balance: pitch dan roll berdampingan. */
function PidBlock({ title, axis, items, dis, foot }: { title: string; axis: string; items: HmSlider[]; dis: boolean; foot?: string }) {
  return (
    <div className="hm-pid-block" data-axis={axis}>
      <div className="hm-pid-h">
        <b>{title}</b>
        <span>{axis}</span>
      </div>
      <Sliders items={items} disabled={dis} />
      {foot && <p className="hm-pid-foot">{foot}</p>}
    </div>
  );
}

function TabMain({ dis }: { dis: boolean }) {
  useHmVersion();
  const mode = hm.modeName;
  const sim = hm.source === "sim";
  return (
    <>
      <Card title="Mode balance" note={sim ? "Simulasi: geser dorongan di bawah untuk melihat robot menahan miring." : "STOP selalu bisa ditekan, juga saat kendali terkunci."}>
        <div className="hm-grid2">
          <Cmd cmd="balance" tone="go" big active={mode === "BALANCE"} disabled={dis}>Balance</Cmd>
          <Cmd cmd="stop" tone="stop" big>Stop</Cmd>
        </div>
        {sim && <Disturb which={["p", "r"]} disabled={false} />}
      </Card>
      <Card title="PID balance" note="P menggeser pinggul melawan miring, I menghapus miring yang menetap, D meredam ayunan. Ki = 0 berarti suku I mati. Nilai langsung dikirim ke robot, juga saat balance berjalan.">
        {!sim && hm.robotHasKi === false && (
          <p className="hm-warn" role="status">Firmware di robot belum punya suku I: slider Ki tidak berpengaruh sampai slave humanoid di-flash ulang.</p>
        )}
        <div className="hm-pid">
          <PidBlock title="Pitch" axis="depan · belakang" items={PID_PITCH} dis={dis} />
          <PidBlock
            title="Roll"
            axis="kiri · kanan"
            items={PID_ROLL}
            dis={dis}
            foot={
              !sim && hm.robotHasKi === false
                ? "Firmware lama di robot: Kp & Kd roll belum menggeser pinggul saat balance (hanya saat jalan)."
                : hm.cfg.roll_com
                  ? "Kp, Ki & Kd roll menggeser pinggul ke samping relatif telapak, maks ±8 mm."
                  : "Pinggul ikut PID roll MATI (robto_v3 asli): Kp & Kd roll tidak berpengaruh saat balance, Ki roll tetap bekerja."
            }
          />
        </div>
      </Card>
      <RollScope />
      <Card title="Tuning roll" note="Empat lapisan penahan miring samping, urut sama dengan bar 1–4 di atas.">
        <Sliders items={ROLL_SLIDERS} disabled={dis} />
        <details className="hm-more">
          <summary>Kalibrasi arah servo & IMU</summary>
          <div className="hm-grid2">
            <Cmd cmd="inv_roll" disabled={dis}>Balik arah roll</Cmd>
            <Cmd cmd="inv_imu_r" disabled={dis}>Balik IMU roll</Cmd>
            <Cmd cmd="inv_hiproll" disabled={dis}>Balik servo 9</Cmd>
            <Cmd cmd="inv_hiproll_r" disabled={dis}>Balik servo 10</Cmd>
            <Cmd cmd="inv_imu_p" disabled={dis}>Balik IMU pitch</Cmd>
            <Toggle on={hm.cfg.backlashEnabled} label="Kompensasi gear" code={hm.cfg.backlashEnabled ? "bl_off" : "bl_on"} disabled={dis} onClick={() => void hm.send(hm.cfg.backlashEnabled ? "bl_off" : "bl_on")} />
            <Toggle on={hm.cfg.roll_com} label="Pinggul ikut PID roll" code="roll_com" disabled={dis} onClick={() => void hm.send("roll_com")} />
          </div>
        </details>
      </Card>
    </>
  );
}

function TabGait({ dis }: { dis: boolean }) {
  useHmVersion();
  const mode = hm.modeName;
  const c = hm.cfg;
  return (
    <>
      <Card title="Jalan" note={`Walk = siklus kaki kanan lalu kiri; tiap langkah menunggu IMU tenang ${(c.imu_hold / 1000).toFixed(1)} s. Stop kembali halus ke posisi HOME.`}>
        <div className="hm-grid2">
          <Cmd cmd="walk_rl" tone="go" big active={mode === "WALK_RL"} disabled={dis}>Walk</Cmd>
          <Cmd cmd="stop" tone="stop" big>Stop</Cmd>
        </div>
      </Card>
      <details className="hm-adv">
        <summary>
          <span>Pengaturan lanjutan</span>
          <small>gerak lain, uji per fase, tuning langkah</small>
        </summary>
        <Card title="Gerak lain">
          <div className="hm-grid3">
            <Cmd cmd="walk" active={mode === "WALK"} disabled={dis}>Walk terus</Cmd>
            <Cmd cmd="march" active={mode === "MARCH"} disabled={dis}>March</Cmd>
            <Cmd cmd="step" disabled={dis}>Step 1×</Cmd>
            <Cmd cmd="rl" disabled={dis}>1 pasang</Cmd>
            <Cmd cmd="home" disabled={dis}>Home</Cmd>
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
        <Card title="Tunggu IMU tenang">
          <Toggle on={c.imu_wait} label={`Tunggu IMU ${(c.imu_hold / 1000).toFixed(1)} s`} code="imu_wait" disabled={dis} onClick={() => void hm.send("imu_wait")} />
          <Sliders items={IMU_GATE_SLIDERS} disabled={dis} />
        </Card>
        <Card title="Tuning langkah">
          <Sliders items={GAIT_SLIDERS} disabled={dis} />
        </Card>
      </details>
    </>
  );
}

/** Angka IMU langsung dari frame 3D (tanpa render ulang React). */
function ImuReadout() {
  const t = useRef<Record<string, HTMLElement | null>>({});
  const ref = (k: string) => (el: HTMLElement | null) => {
    t.current[k] = el;
  };
  useEffect(() => {
    let n = 0;
    return onFrame(({ imuP, imuR, imuY }) => {
      if (n++ % 4) return;
      const f = (v: number) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(1) + "°";
      const T = t.current;
      if (T.p) T.p.textContent = f(imuP);
      if (T.r) T.r.textContent = f(imuR);
      if (T.y) T.y.textContent = f(imuY);
    });
  }, []);
  return (
    <div className="hm-imu-read">
      {[
        ["p", "Pitch"],
        ["r", "Roll"],
        ["y", "Yaw"],
      ].map(([k, label]) => (
        <div key={k}>
          <span>{label}</span>
          <b ref={ref(k)} className="mono">+0.0°</b>
        </div>
      ))}
    </div>
  );
}

function TabImu({ dis, openLog }: { dis: boolean; openLog: () => void }) {
  useHmVersion();
  useHmTick(500);
  const sim = hm.source === "sim";
  const live = hm.live;
  const f = hm.st.robotFlags;
  let status: { cls: string; text: string };
  if (sim) status = { cls: "sim", text: "Simulasi: IMU = slider dorongan di tab Utama" };
  else if (!live) status = { cls: "wait", text: "Menunggu data robot" };
  else if (f & HM_FLAG.IMU_OK) status = { cls: "ok", text: f & HM_FLAG.IMU_SIM ? "BNO055 terbaca · IMU palsu (imu_sim) aktif" : "BNO055 terbaca" };
  else status = { cls: "bad", text: "BNO055 tidak terbaca — jalankan Scan I2C" };
  return (
    <>
      <Card title="IMU BNO055" aside={<span className={"hm-imu-st " + status.cls}><i />{status.text}</span>}>
        <ImuReadout />
        <div className="hm-grid2">
          <Cmd cmd="imu_zero" tone="go" big disabled={dis} title="Robot berdiri tegak & diam, lalu tekan">Tare nol</Cmd>
          <Cmd cmd="imu_scan" big disabled={dis} title="Cari perangkat di bus I2C (SDA 21, SCL 22)">Scan I2C</Cmd>
        </div>
        <p className="hm-note">
          <b>Tare nol</b>: berdirikan robot tegak dan diam, lalu tekan. Pitch, roll dan yaw sekarang jadi 0°.{" "}
          <b>Scan I2C</b>: cek kabel BNO055 (SDA 21, SCL 22). Keduanya menghentikan gerakan robot dulu (mode IDLE).{" "}
          {!sim && (
            <button type="button" className="hm-link" onClick={openLog}>
              Lihat hasil di Monitor
            </button>
          )}
        </p>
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

/**
 * Panel kanan (permintaan tim 8 Des): Utama = balance + PID 2 blok + tuning roll,
 * Jalan = Walk/Stop (sisanya di pengaturan lanjutan), IMU = tare & scan I2C, 13 Servo, Monitor.
 */
export default function HmDock({ locked, lockNotice }: { locked: boolean; lockNotice?: ReactNode }) {
  const [tab, setTab] = useState<TabKey>("main");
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
        {tab === "main" && <TabMain dis={locked} />}
        {tab === "gait" && <TabGait dis={locked} />}
        {tab === "imu" && <TabImu dis={locked} openLog={() => pick("log")} />}
        {tab === "servo" && <TabServo dis={locked} />}
        {tab === "log" && <TabLog dis={locked} />}
      </div>
    </aside>
  );
}
