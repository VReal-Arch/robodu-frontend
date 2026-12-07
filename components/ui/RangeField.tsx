"use client";

import { useEffect, useId, useRef, useState } from "react";
import { fmt } from "@/lib/format";

/**
 * Slider + kotak angka untuk satu besaran.
 *  - `live`  : nilai dikirim tiap kali slider bergerak (simulasi, mode Manual humanoid)
 *  - lainnya : nilai dikirim sekali saat slider DILEPAS atau angka diketik (Enter / keluar kotak).
 *    Ini mencegah satu tarikan slider menjadi puluhan perintah ke alat.
 */
export default function RangeField({
  label,
  hint,
  unit,
  value,
  min,
  max,
  lo = min,
  hi = max,
  step,
  digits = 1,
  live = false,
  disabled = false,
  marks,
  onCommit,
}: {
  label: string;
  hint?: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  /** Batas nilai yang boleh dipilih kalau lebih sempit dari skala min..max
   *  (bagian di luarnya tetap tampil di track, diarsir). */
  lo?: number;
  hi?: number;
  step: number;
  digits?: number;
  live?: boolean;
  disabled?: boolean;
  marks?: number[];
  onCommit: (v: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [text, setText] = useState(fmt(value, digits));
  const dragging = useRef(false);
  const editing = useRef(false);

  // nilai dari luar (server / preset) menggantikan isian kalau tidak sedang dipegang
  useEffect(() => {
    if (!dragging.current) setDraft(value);
    if (!editing.current) setText(fmt(value, digits));
  }, [value, digits]);

  const clamp = (v: number) => Math.max(lo, Math.min(hi, v));
  const commit = (v: number) => {
    const c = clamp(v);
    setDraft(c);
    setText(fmt(c, digits));
    if (c !== value || live) onCommit(c);
  };
  const endDrag = () => {
    if (!dragging.current) return;
    dragging.current = false;
    commit(draft);
  };
  const dirty = !live && Math.abs(draft - value) > 1e-9;
  const at = (v: number) => ((v - min) / (max - min || 1)) * 100;
  const pct = at(draft);

  return (
    <div className={"rf" + (disabled ? " rf-off" : "") + (dirty ? " rf-dirty" : "")}>
      <div className="rf-head">
        <label htmlFor={id} className="rf-label">
          {label}
          {hint && <small>{hint}</small>}
        </label>
        <span className="rf-num">
          <input
            aria-label={label + " (angka)"}
            inputMode="decimal"
            value={text}
            disabled={disabled}
            onFocus={() => (editing.current = true)}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              editing.current = false;
              const n = parseFloat(text.replace(",", "."));
              if (isFinite(n)) commit(n);
              else setText(fmt(value, digits));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") {
                setText(fmt(value, digits));
                editing.current = false;
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          {unit && <i>{unit}</i>}
        </span>
      </div>
      <div className="rf-track" style={{ ["--p" as string]: pct + "%", ["--lo" as string]: at(lo) + "%", ["--hi" as string]: at(hi) + "%" }}>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={draft}
          disabled={disabled}
          onPointerDown={() => (dragging.current = true)}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onBlur={endDrag}
          onKeyUp={() => commit(draft)}
          onChange={(e) => {
            const v = clamp(parseFloat(e.target.value));
            setDraft(v);
            setText(fmt(v, digits));
            if (live) onCommit(v);
          }}
        />
        {marks?.map((m) => (
          <span key={m} className="rf-mark" style={{ left: ((m - min) / (max - min || 1)) * 100 + "%" }} />
        ))}
      </div>
      <div className="rf-range">
        <span>{fmt(min, digits)}</span>
        {dirty && <em>lepas untuk mengirim</em>}
        <span>{fmt(max, digits)}</span>
      </div>
    </div>
  );
}
