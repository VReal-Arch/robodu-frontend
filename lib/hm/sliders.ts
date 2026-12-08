import type { HmCfgNumKey } from "./kin";

// Daftar slider tuning robto_v3 (sama dengan simulasi_urdf_irl.html).
// cmd = perintah Serial yang dikirim ("<cmd> <nilai>"); null = hanya visual di web.

export interface HmSlider {
  key: HmCfgNumKey;
  cmd: string | null;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  desc: string;
}

export const decimalsOf = (step: number) => (step < 0.1 ? 2 : step < 1 ? 1 : 0);

// PID balance 2 blok (mode 'balance' robto_v3 + suku I ROBODU, 8 Des 2026). Zona diam berlaku untuk P dan I.
// Ki = 0 -> perilaku identik dengan firmware lama (P + D). Sumbangan I dibatasi 8 mm (pitch) / 4 mm (roll).
export const PID_PITCH: HmSlider[] = [
  { key: "kp_p", cmd: "kp_p", label: "Kp · geser CoM", min: 0.1, max: 4, step: 0.05, unit: "", desc: "Kekuatan geser pinggul depan/belakang melawan miring pitch." },
  { key: "ki_p", cmd: "ki_p", label: "Ki · hapus miring sisa", min: 0, max: 2, step: 0.02, unit: "", desc: "Menjumlah miring pitch yang menetap lalu menggeser pinggul sampai hilang. 0 = mati." },
  { key: "kd", cmd: "kd", label: "Kd · redam gyro", min: 0, max: 1.5, step: 0.02, unit: "", desc: "Rem kecepatan ayun depan/belakang." },
  { key: "deadband", cmd: "deadband", label: "Zona diam", min: 0.5, max: 18, step: 0.5, unit: "°", desc: "Miring pitch di bawah nilai ini dibiarkan." },
];
export const PID_ROLL: HmSlider[] = [
  { key: "kp_r", cmd: "kp_r", label: "Kp · geser pinggul", min: 0.2, max: 6, step: 0.05, unit: "mm/°", desc: "Geser pusat massa pinggul ke samping melawan miring roll." },
  { key: "ki_r", cmd: "ki_r", label: "Ki · hapus miring sisa", min: 0, max: 2, step: 0.02, unit: "", desc: "Untuk badan yang terus condong ke satu sisi (beban tidak rata). 0 = mati." },
  { key: "kd_r", cmd: "kd_r", label: "Kd · rem goyang", min: 0, max: 2, step: 0.02, unit: "", desc: "Redam ayunan samping dari gyro supaya tidak membal." },
  { key: "roll_db", cmd: "roll_db", label: "Zona diam", min: 0.3, max: 12, step: 0.1, unit: "°", desc: "2,2° supaya miring sedikit langsung ditahan." },
];

// Lapisan penahan roll (urutan sama dengan bar 1–4 di grafik roll).
export const ROLL_SLIDERS: HmSlider[] = [
  { key: "kp_hout", cmd: "kp_hout", label: "1 · Buka keluar servo 9 & 10", min: 0, max: 5.5, step: 0.1, unit: "", desc: "Kedua paha (Ch9 & Ch10) melebar keluar membentuk kuda-kuda /\\ saat roll." },
  { key: "diff_z", cmd: "diff_z", label: "2 · Beda panjang lutut kiri-kanan", min: 0, max: 2.5, step: 0.05, unit: "mm/°", desc: "Luruskan kaki sisi jatuh & tekuk kaki lawan (Ch5/6)." },
  { key: "kp_ar", cmd: "kp_ar", label: "3 · Torsi ankle roll", min: 0, max: 2.5, step: 0.05, unit: "°/°", desc: "Tekan telapak Ch1 & Ch2 ke lantai (aman sampai ±16° berkat bracket 55 mm)." },
  { key: "body_r", cmd: "body_r", label: "4 · Counter-lean badan atas", min: 0, max: 1.6, step: 0.05, unit: "°/°", desc: "Condongkan bobot dada & tangan melawan arah miring samping." },
  { key: "r_preload", cmd: "r_preload", label: "Boost awal roll", min: 0, max: 4.5, step: 0.1, unit: "°", desc: "Loncatan halus melewati celah gear servo roll begitu lewat zona diam." },
  { key: "sag", cmd: "sag", label: "Preload tumpuan 1 kaki", min: 0, max: 8, step: 0.1, unit: "°", desc: "Cegah pinggul melorot ke samping saat mengangkat 1 kaki." },
  { key: "bl_roll", cmd: "bl_roll", label: "Kompensasi gear roll", min: 0, max: 5, step: 0.05, unit: "°", desc: "Pulsa balik arah untuk 4 servo roll (Ch1, 2, 9, 10)." },
];

export const GAIT_SLIDERS: HmSlider[] = [
  { key: "comback", cmd: "comback", label: "Bias CoM ke belakang", min: -5, max: 18, step: 0.5, unit: "mm", desc: "Tarik pinggul ke belakang saat jalan supaya tidak jatuh ke depan." },
  { key: "trunkback", cmd: "trunkback", label: "Tegakkan badan ke belakang", min: -4, max: 10, step: 0.5, unit: "°", desc: "Kompensasi dada condong ke depan saat melangkah." },
  { key: "stepx", cmd: "stepx", label: "Panjang langkah", min: 5, max: 35, step: 1, unit: "mm", desc: "Jarak jangkauan kaki ayun ke depan." },
  { key: "liftz", cmd: "liftz", label: "Tinggi angkat kaki", min: 4, max: 65, step: 1, unit: "mm", desc: "Jarak bebas telapak di fase R2/R3 & L2/L3." },
  { key: "shifty", cmd: "shifty", label: "Geser pinggul ke kaki tumpu", min: 8, max: 38, step: 0.5, unit: "mm", desc: "Lebar geser CoM ke kaki penopang (R1 / L1)." },
  { key: "tilt", cmd: "tilt", label: "Miring bantu tumpuan", min: 0, max: 15, step: 0.5, unit: "°", desc: "Kemiringan roll badan saat bertumpu satu kaki." },
  { key: "wcrouch", cmd: "wcrouch", label: "Tekuk lutut saat jalan", min: 0, max: 12, step: 0.5, unit: "mm", desc: "Kedalaman kuda-kuda selama siklus berjalan." },
  { key: "lcrouch", cmd: "lcrouch", label: "Peredam mendarat", min: 0, max: 12, step: 0.5, unit: "mm", desc: "Redam kejut lutut saat kaki mendarat (R4 / L4)." },
  { key: "pushz", cmd: "pushz", label: "Tolakan kaki tumpu", min: 0, max: 6, step: 0.5, unit: "mm", desc: "Luruskan sedikit kaki penopang saat kaki lawan terangkat." },
  { key: "toe", cmd: "toe", label: "Angkat ujung jari", min: -10, max: 20, step: 0.5, unit: "°", desc: "Sudut telapak supaya ujung kaki tidak tersangkut." },
  { key: "wspeed", cmd: "wspeed", label: "Durasi fase jalan", min: 150, max: 1800, step: 20, unit: "ms", desc: "Makin kecil makin cepat; makin besar makin halus." },
  { key: "speed", cmd: "speed", label: "Durasi uji R1..R5", min: 150, max: 2500, step: 25, unit: "ms", desc: "Durasi tiap tahap saat diuji satu per satu." },
  { key: "settle", cmd: "settle", label: "Jeda tenang antar fase", min: 0, max: 1200, step: 20, unit: "ms", desc: "Waktu redam getar singkat di ujung fase." },
];

// Gerbang "IMU konstan" di antara langkah jalan.
export const IMU_GATE_SLIDERS: HmSlider[] = [
  { key: "imu_hold", cmd: "imu_hold", label: "Lama IMU harus tenang", min: 200, max: 5000, step: 50, unit: "ms", desc: "1000 ms = robot wajib tenang 1 detik sebelum ganti siklus." },
  { key: "imu_tol", cmd: "imu_tol", label: "Toleransi sudut tenang", min: 0.15, max: 4, step: 0.05, unit: "°", desc: "Batas goyang pitch/roll supaya dianggap tenang." },
  { key: "imu_rate", cmd: "imu_rate", label: "Batas gyro tenang", min: 0.5, max: 20, step: 0.5, unit: "dps", desc: "Batas kecepatan sudut gyro saat berhenti." },
];

// Parameter yang tidak lagi punya slider (Tier 3, geometri) tapi tetap dikenali kalau
// diketik di Monitor, supaya nilai di web ikut berubah.
export const HIDDEN_CMDS: [string, HmCfgNumKey][] = [
  ["rec_trig", "rec_trig"], ["rec_step", "rec_step"], ["rec_lift", "rec_lift"], ["rec_hip", "rec_hip"],
  ["rec_follow", "rec_follow"], ["rec_crouch", "rec_crouch"], ["rec_hold", "rec_hold"], ["rec_tol", "rec_tol"],
  ["rec_trig_r", "rec_trig_r"], ["rec_step_y", "rec_step_y"], ["bl_pitch", "bl_pitch"], ["ankle_h", "ankle_h"],
];
