"use client";

import { useEffect } from "react";
import { useStore } from "@/store/store";
import { ROBOTS } from "@/lib/robots";
import RobotDropdown from "@/components/RobotDropdown";
import DigitalTwin from "@/components/DigitalTwin";
import SensorPanel from "@/components/SensorPanel";
import HandshakePanel from "@/components/HandshakePanel";

// Digital twin (notulen UI/UX): gambar kit yang menyamai alat saat berjalan,
// nilai IMU/encoder dari alat, dan handshake koneksi web <-> alat.
export default function TwinPage() {
  // Link langsung ke twin satu kit: /twin?robot=lin_pend_1
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("robot");
    if (id && ROBOTS.some((r) => r.id === id)) useStore.getState().selectRobot(id);
  }, []);

  return (
    <div className="fade-up">
      <RobotDropdown />
      <div className="twin-wrap">
        <DigitalTwin />
        <div className="stack-18">
          <SensorPanel />
          <HandshakePanel />
        </div>
      </div>
    </div>
  );
}
