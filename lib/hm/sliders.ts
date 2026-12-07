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

export const ROLL_SLIDERS: HmSlider[] = [
  { key: "roll_db", cmd: "roll_db", label: "Zona diam ROLL", min: 0.3, max: 12, step: 0.1, unit: "°", desc: "Kunci utama: 2,2° supaya miring sedikit langsung ditahan." },
  { key: "kp_hout", cmd: "kp_hout", label: "1 · Buka keluar servo 9 & 10", min: 0, max: 5.5, step: 0.1, unit: "", desc: "Kedua paha (Ch9 & Ch10) melebar keluar membentuk kuda-kuda /\\ saat roll." },
  { key: "kp_r", cmd: "kp_r", label: "Geser bantu pinggul roll", min: 0.2, max: 6, step: 0.05, unit: "mm/°", desc: "Geser halus pusat massa pinggul membantu kuda-kuda lebar." },
  { key: "kd_r", cmd: "kd_r", label: "Rem goyang roll", min: 0, max: 2, step: 0.02, unit: "", desc: "Meredam ayunan samping dari gyro (deadband 5 dps) supaya tidak membal." },
  { key: "diff_z", cmd: "diff_z", label: "2 · Beda panjang lutut kiri-kanan", min: 0, max: 2.5, step: 0.05, unit: "mm/°", desc: "Luruskan kaki sisi jatuh & tekuk kaki lawan (Ch5/6) untuk melawan backlash." },
  { key: "kp_ar", cmd: "kp_ar", label: "3 · Torsi ankle roll +1 cm", min: 0, max: 2.5, step: 0.05, unit: "°/°", desc: "Tekan telapak Ch1 & Ch2 ke lantai (aman sampai ±16° berkat bracket 55 mm)." },
  { key: "body_r", cmd: "body_r", label: "4 · Counter-lean badan atas", min: 0, max: 1.6, step: 0.05, unit: "°/°", desc: "Condongkan bobot dada & tangan melawan arah miring samping." },
  { key: "r_preload", cmd: "r_preload", label: "Boost penembus backlash roll", min: 0, max: 4.5, step: 0.1, unit: "°", desc: "Loncatan halus melewati celah gear servo roll begitu lewat roll_db." },
  { key: "rec_trig_r", cmd: "rec_trig_r", label: "Ambang langkah samping (Tier 3)", min: 7, max: 35, step: 0.5, unit: "°", desc: "Kemiringan roll yang memicu langkah kuda-kuda ke samping." },
  { key: "rec_step_y", cmd: "rec_step_y", label: "Lebar langkah samping", min: 8, max: 26, step: 0.5, unit: "mm", desc: "Jarak melebar telapak saat menangkap jatuh ke samping." },
  { key: "sag", cmd: "sag", label: "Preload tumpuan 1 kaki", min: 0, max: 8, step: 0.1, unit: "°", desc: "Cegah pinggul melorot ke samping saat mengangkat 1 kaki (R2/L2)." },
  { key: "bl_roll", cmd: "bl_roll", label: "Kompensasi histeresis gear roll", min: 0, max: 5, step: 0.05, unit: "°", desc: "Pulsa balik arah untuk 4 servo roll (Ch1, 2, 9, 10)." },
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

export const IMU_SLIDERS: HmSlider[] = [
  { key: "imu_hold", cmd: "imu_hold", label: "Lama IMU harus konstan", min: 200, max: 5000, step: 50, unit: "ms", desc: "1000 ms = robot wajib tenang 1 detik sebelum ganti siklus." },
  { key: "imu_tol", cmd: "imu_tol", label: "Toleransi sudut konstan", min: 0.15, max: 4, step: 0.05, unit: "°", desc: "Batas goyang pitch/roll supaya dianggap konstan." },
  { key: "imu_rate", cmd: "imu_rate", label: "Batas gyro konstan", min: 0.5, max: 20, step: 0.5, unit: "dps", desc: "Batas kecepatan sudut gyro saat berhenti." },
  { key: "sag", cmd: "sag", label: "Preload anti-sag gravitasi", min: 0, max: 8, step: 0.1, unit: "°", desc: "Lawan kemiringan akibat backlash gear saat berdiri satu kaki." },
  { key: "bl_roll", cmd: "bl_roll", label: "Kompensasi backlash roll", min: 0, max: 5, step: 0.05, unit: "°", desc: "Pulsa balik arah untuk Ch1, Ch2, Ch9, Ch10." },
  { key: "bl_pitch", cmd: "bl_pitch", label: "Kompensasi backlash pitch", min: 0, max: 5, step: 0.05, unit: "°", desc: "Pulsa balik arah untuk Ch3..Ch8." },
  { key: "ankle_h", cmd: "ankle_h", label: "Tinggi bracket ankle → roll", min: 40, max: 70, step: 0.5, unit: "mm", desc: "55,0 mm = desain URDF modifikasi +1 cm." },
  { key: "simSlopDeg", cmd: null, label: "Visualisasi slop gear (simulasi)", min: 0, max: 6, step: 0.1, unit: "°", desc: "Kemiringan backlash pada model kanan saat belum ada IMU asli. Hanya di web." },
];

export const BAL_SLIDERS: HmSlider[] = [
  { key: "rec_trig", cmd: "rec_trig", label: "Ambang pemicu Tier 3 pitch", min: 6, max: 35, step: 0.5, unit: "°", desc: "Kemiringan pitch yang memicu langkah maju/mundur." },
  { key: "rec_step", cmd: "rec_step", label: "Jarak langkah maju/mundur", min: 10, max: 36, step: 1, unit: "mm", desc: "Seberapa jauh kaki melangkah ke depan/belakang." },
  { key: "rec_lift", cmd: "rec_lift", label: "Tinggi angkat telapak Tier 3", min: 10, max: 65, step: 1, unit: "mm", desc: "Tinggi angkat kaki penyelamat supaya tidak terseret." },
  { key: "rec_hip", cmd: "rec_hip", label: "Boost angkat paha Ch7/8", min: 0, max: 28, step: 0.5, unit: "°", desc: "Tambahan angkatan servo hip pitch 7 & 8 saat Tier 3." },
  { key: "rec_follow", cmd: "rec_follow", label: "Rasio ikut kaki sebelah", min: 0.15, max: 0.92, step: 0.02, unit: "×", desc: "Seberapa kuat kaki tumpu ikut menekuk menopang kuda-kuda." },
  { key: "rec_crouch", cmd: "rec_crouch", label: "Crouch kuda-kuda Tier 3", min: 2, max: 16, step: 0.5, unit: "mm", desc: "Rendahkan CoM saat menangkap beban jatuh." },
  { key: "rec_hold", cmd: "rec_hold", label: "Tahan stabil sebelum kembali", min: 150, max: 3500, step: 50, unit: "ms", desc: "Lama IMU tenang sebelum kedua kaki kembali sejajar." },
  { key: "rec_tol", cmd: "rec_tol", label: "Toleransi tenang untuk kembali", min: 0.2, max: 5, step: 0.1, unit: "°", desc: "Batas goyang IMU untuk kembali berdiri sejajar." },
  { key: "kp_p", cmd: "kp_p", label: "Gain CoM pitch", min: 0.1, max: 4, step: 0.05, unit: "", desc: "Kekuatan geser pinggul depan/belakang di mode balance." },
  { key: "kd", cmd: "kd", label: "Redaman gyro pitch", min: 0, max: 1.5, step: 0.02, unit: "", desc: "Rem kecepatan ayun depan/belakang." },
  { key: "deadband", cmd: "deadband", label: "Zona diam pitch", min: 0.5, max: 18, step: 0.5, unit: "°", desc: "Zona diam khusus sumbu pitch depan/belakang." },
];
