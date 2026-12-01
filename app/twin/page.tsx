"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Digital Twin sekarang satu halaman dengan kontrol: /control.
// Link lama (/twin?robot=...&sim=run) diteruskan dengan parameter yang sama.
export default function TwinRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/control" + window.location.search);
  }, [router]);
  return <p className="redirect-note">Membuka Kontrol &amp; Twin…</p>;
}
