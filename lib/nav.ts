import type { IconName } from "@/components/Icon";

/** Navigation entries shared by the header nav and the mobile drawer. */
export const NAV: { href: string; icon: IconName; label: string }[] = [
  { href: "/", icon: "home", label: "Dashboard" },
  { href: "/control", icon: "sliders", label: "Kontrol & Twin" },
  { href: "/data", icon: "chart", label: "Data" },
  { href: "/panduan", icon: "info", label: "Panduan" },
  { href: "/settings", icon: "plug", label: "Settings" },
];

/** Judul halaman: [judul, keterangan singkat]. */
export const TITLES: Record<string, [string, string]> = {
  "/": ["Dashboard", "Semua unit sekaligus"],
  "/control": ["Kontrol & Twin", "Twin 3D, grafik, dan tuning dalam satu layar"],
  "/data": ["Data", "Riwayat telemetri unit terpilih"],
  "/twin": ["Kontrol & Twin", ""],
  "/settings": ["Settings", "Server, handshake, dan kendali unit"],
  "/panduan": ["Panduan", "Koneksi dan penggunaan kit"],
};
