# Deploy robodu.id ke Hostinger (Node.js Web App)

robodu.id dijalankan sebagai **aplikasi Node.js (server Next.js)**, bukan file
statis di `public_html`. Jadi yang di-deploy adalah **kode lengkap** ini, lalu
Hostinger yang menjalankan `npm install`, `npm run build`, dan `npm start`.

## Pengaturan aplikasi di hPanel

| Pengaturan | Nilai |
|---|---|
| Framework | Next.js |
| Versi Node.js | 20.x (minimal 18.18) |
| Root directory | folder yang berisi `package.json` ini |
| Install command | `npm install` |
| Build command | `npm run build` |
| Start command | `npm start` |
| Output directory | `.next` (kalau diminta) |
| Environment variable | `NEXT_PUBLIC_WS_URL` = `wss://api.robodu.id/ws` |

Environment variable sudah ada juga di file `.env.production`, jadi build tetap
benar walau belum diisi di hPanel. Kalau diisi di hPanel, nilai hPanel yang dipakai.
Port tidak perlu diatur: `npm start` otomatis memakai port dari Hostinger.

## Langkah deploy

1. hPanel → **Websites** → robodu.id → bagian **Node.js** (aplikasi yang sudah ada).
2. Ganti sumber kodenya dengan isi zip ini:
   - **Lewat GitHub**: push isi folder ini ke repo yang tersambung, lalu tekan
     **Redeploy** / **Deploy**.
   - **Upload file**: upload zip ini sebagai sumber baru (jangan ikutkan folder
     `node_modules` dan `.next`), lalu **Deploy**.
3. Tunggu build selesai. Di log build harus ada daftar halaman:
   `/`, `/control`, `/data`, `/panduan`, `/settings`, `/twin`.
4. Kalau Hostinger CDN aktif, tekan **Clear cache** / **Purge**.
5. Buka https://robodu.id dengan **Ctrl+F5**, lalu cek:
   - menu **Panduan** ada di bar atas,
   - https://robodu.id/panduan terbuka,
   - Settings menunjukkan **Server — Online**.

## Bersihkan sisa upload statis

File hasil upload statis sebelumnya di `public_html` (misalnya `index.html`,
`panduan.html`, folder `_next`) tidak dipakai server Node.js. Kembalikan
`public_html` dari backup atau hapus file-file itu supaya tidak membingungkan.

## Cek di laptop sebelum deploy (opsional)

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

## Mode statis (hanya kalau suatu saat pindah ke public_html)

Set `STATIC_EXPORT=1` sebelum `npm run build`. Hasilnya ada di folder `out/` dan
diupload ke `public_html` (file `public/.htaccess` ikut ter-copy). Mode ini
**tidak** dipakai robodu.id sekarang.

## Isi versi ini (10 November 2026)

- Halaman baru **/panduan**: tata cara koneksi dan penggunaan alat. Teksnya di
  `lib/panduan.ts`.
- Koneksi lebih tahan putus: robot yang putus sesaat tersambung lagi otomatis,
  status "Menyambung…", ping WebSocket (aktif kalau backend sudah mendukung),
  peringatan saat perintah tidak terkirim.
- Pesan homing Rotary disesuaikan (lengan di tengah, pendulum diam).
- Tombol E-Stop tidak lagi terdorong keluar layar pada lebar 1024–1279 px.
- **12 November 2026:** panel Homing kini juga muncul untuk Linear (perlu firmware
  master dengan `HOMING_TYPES { "rot_pend", "lin_pend" }`). Petunjuk dan pesan gagal
  homing berbeda untuk Rotary dan Linear. Panduan bagian Linear diperbarui.
- **16 November 2026:** halaman Panduan disesuaikan: semua kit tersambung ke Master
  Board tanpa kabel (ESP-NOW), bagian "Koneksi Kabel" menjadi "Koneksi Kit".
- **24-25 November 2026 (notulen UI/UX):**
  - Halaman baru **Digital Twin** (`/twin`): gambar tiap kit (ball & beam, bi-rotor,
    linear, rotary, humanoid sederhana) yang bergerak mengikuti telemetri alat. Kalau
    alat belum tersambung, twin menjalankan simulasi di browser (hukum kendali firmware,
    parameter fisik perkiraan) dan tidak mengirim perintah ke alat.
  - Panel **Nilai Sensor IMU & Encoder**: isi paket 17 byte slave beserta sensornya.
  - Panel **Handshake Koneksi** (di Digital Twin dan Settings): HELLO / HELLO_ACK,
    snapshot awal, broker, telemetri Master Board, link ESP-NOW kit, sinkron
    setpoint & PID, dan waktu pulang-pergi. HELLO_ACK butuh backend versi 24 November;
    dengan backend lama baris itu ditandai "backend versi lama" dan sisanya tetap jalan.
- **1 Desember 2026 — Digital Twin 3D:**
  - Digital Twin sekarang tampil **3D** (model Blender tiap kit, warna monoton teal),
    dengan tombol **3D / 2D** (pilihan diingat browser; 2D = gambar lama). Kalau WebGL
    atau model gagal, otomatis kembali ke 2D.
  - Dependensi baru: `three` (sudah tercatat di `package.json`, ikut `npm install`).
  - File baru yang **harus ikut di-upload**: `public/models/twin/*.glb` (5 model, total
    ±1,2 MB, kompresi Draco) dan `public/draco/` (decoder Draco, dimuat dari server
    sendiri, tanpa CDN).
  - three.js hanya dimuat saat tampilan 3D dibuka (halaman lain tidak bertambah berat).
  - Link demo: `/twin?robot=humanoid_1&sim=run&gait=walk` (gait: stand, balance, walk).
  - Cara cek setelah deploy: buka https://robodu.id/twin, model 3D muncul di kartu
    Digital Twin, bisa diputar dengan seret mouse.
- **1 Desember 2026 — UI/UX baru, Kontrol & Twin satu halaman:**
  - **Kontrol & Twin** (`/control`) menggabungkan Control & Tuning dan Digital Twin:
    twin 3D/2D + angka utama + grafik + tombol jalan di panel instrumen, setpoint dan gain
    (atau mode humanoid) di kolom kanan. Pilihan **Alat / Simulasi** menentukan ke mana
    tombol bekerja. `/twin` diteruskan ke `/control` (link lama tetap jalan).
  - Kit dipilih lewat tab berikon, unit lewat pil dengan titik status; tombol **Ambil
    kendali** ada di halaman itu (tidak perlu ke Settings, modal pengingat saat buka
    halaman dihapus).
  - Slider setpoint/gain mengirim perintah **saat dilepas**, bukan setiap gerakan.
  - Gain bawaan disamakan dengan firmware, satuan keluaran diperbaiki (%), log aktivitas
    palsu dihapus, grafik Center of Mass humanoid (selalu nol) dihapus.
  - **Humanoid**: mode Idle / Berdiri / Balancing / Walking / Manual. Manual = slider tiap
    sendi per bagian (Pinggul, Kaki, Lengan, Kepala) dengan cermin kiri-kanan dan pose
    cepat; Walking = tombol arah + keyboard W/A/S/D/Q/E, kecepatan, tinggi langkah;
    Balancing = gain Kp/Ki/Kd.
  - Dashboard = papan 15 unit (status, nilai utama, Hz); kepala halaman dibuat ringkas.
  - **Butuh backend & firmware baru untuk humanoid**: perintah `set_joints`, `set_walk`,
    gait `pose`, dan `set_pid` untuk humanoid ditolak backend lama (tombol lain tetap jalan).
    Paket: `robodu-backend_humanoid-kontrol-2026-12-01.zip/.patch`; firmware master
    `robodu-master-FIX.ino` dan slave humanoid sudah diperbarui di folder masing-masing.
- **2 Desember 2026 — perbaikan setelah uji di alat:**
  - Twin 3D tidak lagi "patah" atau miring berlebihan setelah pindah tab kit (dulu
    bi-rotor dan lainnya baru benar setelah refresh): pose awal model disimpan sekali.
  - Ball & Beam: angka dari alat adalah sudut **motor/engkol** (0 = bilah datar), bukan
    sudut bilah. Twin, gambar 2D dan simulasi menghitung sudut bilah lewat geometri
    engkol; panel menampilkan "Sudut bilah" dan "Sudut motor".
  - Panduan Ball & Beam disesuaikan dengan firmware baru (kalibrasi otomatis, bola di
    ujung tidak menghentikan kit). Firmware slave Ball & Beam perlu di-flash ulang.
  - Dashboard tidak lagi berkedip "Offline" untuk putus WebSocket sesaat (< 3 detik).
    Panel Handshake (Settings) menampilkan berapa lama server backend sudah menyala
    (butuh backend 2 Desember); kalau angkanya sering kembali kecil, hosting backend
    me-restart prosesnya.

- **7 Desember 2026 — kendali humanoid baru, notifikasi tersambung, perbaikan 2D/3D:**
  - **Humanoid** di Kontrol & Twin diganti total dengan versi web dari
    `Kendali Humanoid/simulasi_urdf_irl.html`: kembaran 3D URDF (robot ideal kuning vs
    aktual teal, mode Tumpuk / Ideal saja, 5 sudut kamera, HUD IMU) + 6 tab: Roll, Jalan,
    Pitch · Tier 3, IMU · Slop, 13 Servo, Monitor (Serial robot).
  - Tiga sumber perintah: **Alat** (lewat server → Master Board → ESP-NOW ke robot),
    **Simulasi** (mesin robto_v3 di browser, termasuk IK, balance 50 Hz, Tier 3) dan
    **USB** (Web Serial langsung ke ESP32 robot, khusus Chrome/Edge). Halaman pindah
    sendiri ke Alat saat robot baru tersambung, kecuali pengguna sudah memilih sumber.
  - File baru yang **harus ikut di-upload**: `public/models/hm/robodu_urdf.json` dan
    `robodu_urdf.bin` (±320 KB, mesh CAD 14 link). Tanpa library baru.
  - **Notifikasi** di pojok kanan bawah: "Trainer kit tersambung" (4 kit) dan
    "Robot tersambung" (humanoid), juga "… terputus".
  - **2D → 3D**: model 3D tidak lagi bergeser / kosong setelah kembali dari 2D, termasuk
    kalau ukuran jendela atau kit diganti saat 2D.
  - Tampilan ponsel humanoid: kontrol tampilan di atas kanvas, HUD di bawah, kamera
    mundur otomatis di layar potret.
  - **Ball & Beam**: posisi bola dan setpoint tampil **0–27 cm dari ujung sensor**
    (tengah 13,5 cm), bukan lagi −12..12. Hanya tampilan web: firmware dan backend tetap
    memakai 0 = tengah, jadi tidak perlu flash ulang. Ujung 0–1,5 dan 25,5–27 cm di slider
    diarsir karena pusat bola tidak bisa sampai ke sana.
  - **Butuh backend 7 Desember** (`robodu-backend_humanoid-espnow-2026-12-07.zip`):
    perintah `hm_cmd`, telemetri `hm` dan pesan `log`. Backend lama menolak `hm_cmd`;
    halaman tetap terbuka dan mode Simulasi / USB tetap jalan.
- **8 Desember 2026 — kendali humanoid disederhanakan (permintaan tim):**
  - Panggung 3D hanya satu robot: **Simulasi** = model ideal (kuning), **Alat / USB**
    (real-time) = model aktual dari IMU & servo robot (teal). Tampilan "ideal vs aktual",
    "Tumpuk", visualisasi slop/backlash dan kartu "Selisih" dihapus. Tombol HIL dihapus.
  - Tab baru: **Utama** (tombol Balance & Stop, PID balance 2 blok Pitch | Roll, grafik roll,
    tuning roll), **Jalan** (Walk & Stop; gerak lain, uji per fase dan tuning langkah di
    "Pengaturan lanjutan"), **IMU** (Tare nol `imu_zero`, Scan I2C `imu_scan`), **13 Servo**,
    **Monitor**. Tab Tier 3 dihapus kecuali mode balance.
  - Tidak perlu backend atau firmware baru dibanding versi 7 Desember.
- **8 Desember 2026 (sore) — suku I balance + Tier 3 mati:**
  - PID balance sekarang benar-benar PID: slider **Ki** di blok Pitch dan Roll
    (`ki_p`, `ki_r`, 0–2, default 0 = mati). Simulasi memakai rumus yang sama dengan
    firmware (anti-windup 8 mm pitch / 4 mm roll, reset saat Balance/Stop/Tare nol).
  - Kp & Kd roll sekarang benar-benar menggeser pinggul saat balance (di robto_v3 asli
    keduanya saling hapus dengan posisi telapak dan tidak berpengaruh). Bisa dimatikan
    dengan toggle "Pinggul ikut PID roll" (`roll_com`) di Tuning roll › Kalibrasi arah
    servo & IMU. Catatan di bawah blok Roll mengikuti keadaannya.
  - Kalau robot masih memakai firmware lama, kartu PID menampilkan peringatan
    "Firmware di robot belum punya suku I" setelah tombol Sinkron.
  - Langkah otomatis Tier 3 mati secara default, di simulasi maupun firmware.
  - **Perlu flash ulang slave humanoid** (`Firmware Slave Fix/Humanoid/robodu_slave_humanoid`)
    supaya Ki dan Tier 3 OFF berlaku di robot. Backend dan Master Board tidak berubah.
- **10 Desember 2026 — layar "Menunggu telemetri robot" menyebut penyebabnya:**
  - Humanoid lewat Master Board (Alat) sekarang memberi tahu bagian rantai yang putus:
    server, Master Board tidak mengirim, **Master Board masih firmware lama** (telemetri
    tanpa `link` / `hm`), slave humanoid belum terdengar lewat ESP-NOW, atau slave belum
    mengirim data 3D.
  - Cek live 10 Des: web dan backend (`2026.12.07`) sudah terbaru, tapi Master Board masih
    firmware lama, jadi humanoid belum bisa dikendalikan lewat ESP-NOW. Flash
    `Firmware_masterboard/robodu-master-homing/robodu-master-FIX` sekali lewat USB.
  - Backend dan firmware tidak berubah.
- **11 Desember 2026 — humanoid tanpa USB:**
  - Sumber **USB** (Web Serial) dihapus dari halaman humanoid, termasuk tab USB, tombol
    "Hubungkan USB", dan notifikasi "· USB". Humanoid sekarang sama seperti trainer kit
    lain: **Alat** (lewat Master Board + ESP-NOW) atau **Simulasi**.
  - Layar tunggu "slave belum terdengar" menyebut brownout (LED ESP32 padam-nyala).
  - Backend dan Master Board tidak berubah. Firmware humanoid perlu di-flash ulang
    (brownout detector mati + CPU 80 MHz saat radio menyala).
