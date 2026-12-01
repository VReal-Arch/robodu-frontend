import type { RobotFamily } from "@/lib/types";

// Ikon garis per kit (menggantikan emoji). Grid 24x24, garis 1,75 px, sama
// dengan components/Icon.tsx.
const D: Record<RobotFamily, string> = {
  // bilah miring di atas engsel, bola di atasnya
  ball_beam: "M3 15.5L21 10.5M12 13v7M8 20h8M15 8.6a1.9 1.9 0 1 0 0 .01",
  // batang di atas tiang, dua baling-baling
  bi_rotor: "M4 10h16M12 10v10M8 20h8M2 7h5M17 7h5M4.5 7v3M19.5 7v3",
  // rel, kereta, pendulum
  lin_pend: "M2 19h20M7 15h8v4H7zM11 15l4.5-11M15.5 4h.01",
  // base, lengan berputar, pendulum
  rot_pend: "M6 20h12M12 20v-9M12 11h7M19 11l-1.5-8M8.5 11a3.5 1.2 0 1 0 7 0",
  // robot berkaki
  humanoid: "M9 3h6v4H9zM7 8h10v7H7zM9 15v6M15 15v6M7 9l-3 5M17 9l3 5",
};

export default function KitIcon({ family, size = 22 }: { family: RobotFamily; size?: number }) {
  return (
    <svg
      className="ico kit-ico"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={D[family]} />
    </svg>
  );
}
