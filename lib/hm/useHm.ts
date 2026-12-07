"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { hm } from "./engine";

/** Render ulang saat cfg / sumber / log engine humanoid berubah. */
export function useHmVersion() {
  return useSyncExternalStore(hm.subscribe, hm.getVersion, () => 0);
}

/** Render ulang berkala untuk angka yang bergerak terus (sudut servo, umur telemetri). */
export function useHmTick(ms: number, on = true) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => (n + 1) % 1e6), ms);
    return () => clearInterval(t);
  }, [ms, on]);
}
