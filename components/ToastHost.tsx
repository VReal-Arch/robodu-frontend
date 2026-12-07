"use client";

import { useToast } from "@/store/toast";
import Icon from "@/components/Icon";

/** Tumpukan notifikasi di pojok kanan bawah. Dipasang sekali di Providers. */
export default function ToastHost() {
  const toasts = useToast((s) => s.toasts);
  const dismiss = useToast((s) => s.dismiss);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id + ":" + t.at} className={"toast toast-" + t.kind} style={{ ["--ttl" as string]: t.ttl + "ms" }}>
          <span className="toast-ico" aria-hidden>
            <Icon name={t.kind === "ok" ? "link" : t.kind === "warn" ? "alert" : "info"} size={16} />
          </span>
          <div className="toast-text">
            <b>{t.title}</b>
            {t.body && <span>{t.body}</span>}
          </div>
          <button type="button" className="toast-x" onClick={() => dismiss(t.id)} aria-label="Tutup notifikasi">
            <Icon name="close" size={14} />
          </button>
          <i className="toast-bar" aria-hidden />
        </div>
      ))}
    </div>
  );
}
