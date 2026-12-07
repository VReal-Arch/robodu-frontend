import { create } from "zustand";

// Notifikasi singkat di pojok layar (2026-12-07). Dipakai untuk kabar sambungan
// alat: "Trainer kit tersambung" / "Robot tersambung" dan kebalikannya.

export type ToastKind = "ok" | "warn" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
  /** Kunci penggabung: toast dengan kunci sama yang masih tampil diperbarui, bukan ditumpuk. */
  key?: string;
  at: number;
  ttl: number;
}

interface ToastState {
  toasts: Toast[];
  push: (t: { kind: ToastKind; title: string; body?: string; key?: string; ttl?: number }) => void;
  dismiss: (id: number) => void;
}

let seq = 1;
const MAX = 4;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export const useToast = create<ToastState>((set, get) => ({
  toasts: [],
  push: ({ kind, title, body, key, ttl = 5500 }) => {
    const now = Date.now();
    const same = key ? get().toasts.find((t) => t.key === key) : undefined;
    const id = same ? same.id : seq++;
    const next: Toast = { id, kind, title, body, key, at: now, ttl };
    set((s) => ({
      toasts: same ? s.toasts.map((t) => (t.id === id ? next : t)) : [...s.toasts, next].slice(-MAX),
    }));
    const old = timers.get(id);
    if (old) clearTimeout(old);
    timers.set(id, setTimeout(() => get().dismiss(id), ttl));
  },
  dismiss: (id) => {
    const tm = timers.get(id);
    if (tm) clearTimeout(tm);
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

export const toast = (t: Parameters<ToastState["push"]>[0]) => useToast.getState().push(t);
