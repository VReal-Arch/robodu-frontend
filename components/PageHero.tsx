"use client";

import { usePathname } from "next/navigation";
import { TITLES } from "@/lib/nav";

/** Kepala halaman ringkas (judul + keterangan). Halaman kerja butuh ruang, bukan banner. */
export default function PageHero() {
  const pathname = usePathname();
  const [title, sub] = TITLES[pathname] ?? ["Robo-du", ""];
  if (pathname === "/twin") return null;

  return (
    <section className="page-head">
      <div className="page-head-in">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
    </section>
  );
}
