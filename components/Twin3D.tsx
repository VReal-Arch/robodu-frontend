"use client";

import { useEffect, useRef, useState } from "react";
import {
  ACESFilmicToneMapping, Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial,
  Object3D, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial,
  SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { TwinFamily } from "@/lib/twinSim";
import { KitRig, MODEL_URL, VIEW, type RigInput } from "@/lib/twinRig";

// Digital twin 3D: model GLB dari Blender (3D_Trainer_Kit), sendi digerakkan
// dari sampel twin yang sama dengan tampilan 2D (LIVE dari alat atau SIMULASI).

export interface Twin3DFrame extends Omit<RigInput, "t" | "dt"> {
  hud: string; // teks status kecil di pojok kiri atas
}

interface Props {
  family: TwinFamily;
  /** Dipanggil tiap frame, mengembalikan keadaan twin terbaru. */
  read: () => Twin3DFrame;
  /** Dipanggil kalau WebGL / model gagal, supaya induk bisa kembali ke 2D. */
  onFail?: (why: string) => void;
  /**
   * false = tampilan 2D sedang dipakai. Twin3D TIDAK dilepas (2026-12-07): kanvas
   * disembunyikan dan loop berhenti menggambar. Dulu tiap pindah 2D<->3D membuat
   * renderer, konteks WebGL dan rig baru di atas model cache yang sama, sumber
   * "model 3D jadi out of place" setelah kembali dari 2D.
   */
  active?: boolean;
}

// Cache model per kit: berganti kit tidak memuat ulang file yang sama.
const cache = new Map<TwinFamily, Promise<GLTF>>();
let loader: GLTFLoader | null = null;
function loadKit(f: TwinFamily) {
  if (!loader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath("/draco/");
    loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
  }
  let p = cache.get(f);
  if (!p) {
    p = loader.loadAsync(MODEL_URL[f]);
    p.catch(() => cache.delete(f));
    cache.set(f, p);
  }
  return p;
}

export default function Twin3D({ family, read, onFail, active = true }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLSpanElement>(null);
  const readRef = useRef(read);
  readRef.current = read;
  const apiRef = useRef<{ reset: () => void; setFamily: (f: TwinFamily) => void; wake: () => void } | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const [loading, setLoading] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const autoRef = useRef(autoRotate);
  autoRef.current = autoRotate;

  // ---- renderer, scene, loop (sekali per mount)
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      onFail?.("webgl");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    renderer.domElement.className = "twin-3d-canvas";
    wrap.prepend(renderer.domElement);

    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.75;

    scene.add(new HemisphereLight(new Color("#e8f6f4"), new Color("#24403c"), 0.6));
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(-0.9, 1.6, 1.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.01;
    scene.add(sun, sun.target);

    const ground = new Mesh(new PlaneGeometry(6, 6), new ShadowMaterial({ opacity: 0.22 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const camera = new PerspectiveCamera(32, 2, 0.01, 50);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.15;
    controls.maxDistance = 4;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.autoRotateSpeed = 1.2;

    // selama pengguna belum memutar kamera, bingkai ikut ukuran panel
    let moved = false;
    controls.addEventListener("start", () => { moved = true; });
    const holder = new Group();
    scene.add(holder);
    let rig: KitRig | null = null;
    let fam: TwinFamily | null = null;
    let token = 0;

    const frame = (f: TwinFamily, obj: Object3D) => {
      const box = new Box3().setFromObject(obj);
      if (VIEW[f].up) box.max.y += (VIEW[f].up as number) / 1000;
      const size = box.getSize(new Vector3());
      const ctr = box.getCenter(new Vector3());
      const v = VIEW[f];
      // jarak kamera supaya tinggi DAN lebar kit muat (fov three.js = vertikal)
      const tv = Math.tan(((camera.fov * Math.PI) / 180) / 2);
      const th = tv * camera.aspect;
      const wide = Math.max(size.x, size.z) / 2;
      const dist = Math.max(size.y / 2 / tv, wide / th) * v.fill + wide * 0.6;
      const az = (v.az * Math.PI) / 180;
      const el = (v.el * Math.PI) / 180;
      // sedikit di atas tengah: model turun di bingkai, memberi ruang angka di atas
      controls.target.copy(ctr).add(new Vector3(0, size.y * 0.1, 0));
      const tg = controls.target;
      camera.position.set(tg.x + dist * Math.sin(az) * Math.cos(el), tg.y + dist * Math.sin(el), tg.z + dist * Math.cos(az) * Math.cos(el));
      camera.near = dist / 100;
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.update();
      // bayangan matahari mengikuti ukuran kit
      const s = Math.max(size.x, size.z, size.y) * 0.9;
      Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.01, far: 8 });
      sun.position.copy(ctr).add(new Vector3(-0.9, 1.6, 1.2).multiplyScalar(s));
      sun.target.position.copy(ctr);
      sun.shadow.camera.updateProjectionMatrix();
    };

    const setFamily = (f: TwinFamily) => {
      if (f === fam) return;
      fam = f;
      const my = ++token;
      setLoading(true);
      loadKit(f).then(
        (gltf) => {
          if (my !== token) return;
          // pose rig lama dikembalikan ke rest sebelum model (cache) dilepas
          rig?.restore();
          rig = null;
          holder.clear();
          const obj = gltf.scene;
          obj.traverse((o) => {
            const m = o as Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
              const mat = m.material as MeshStandardMaterial;
              if (mat && "envMapIntensity" in mat) mat.envMapIntensity = 1;
            }
          });
          holder.add(obj);
          rig = new KitRig(f, obj);
          moved = false;
          frame(f, obj);
          if (process.env.NODE_ENV !== "production") {
            (window as unknown as Record<string, unknown>).__twin3d = { scene, camera, obj, rig };
          }
          setLoading(false);
        },
        () => {
          if (my === token) onFail?.("model");
        },
      );
    };
    apiRef.current = {
      setFamily,
      reset: () => {
        moved = false;
        if (fam && holder.children[0]) frame(fam, holder.children[0]);
      },
      // kembali dari 2D: ukur ulang panel (selama tersembunyi ukurannya 0) dan,
      // kalau kamera belum diputar pengguna, bingkai ulang dari pose rest.
      wake: () => {
        last = performance.now();
        // pose rest dulu supaya bingkai kamera dihitung dari ukuran kit yang sama,
        // lalu resize() mengukur panel, membingkai ulang dan langsung menggambar pose terkini
        if (!moved && rig) rig.restore();
        resize();
      },
    };

    let raf = 0;
    let last = performance.now();
    let t = 0;
    const resize = () => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (!moved && fam && holder.children[0]) frame(fam, holder.children[0]);
      // setSize mengosongkan kanvas, dan ResizeObserver jalan SESUDAH requestAnimationFrame
      // di frame yang sama: gambar ulang sekarang supaya tidak ada satu frame kosong.
      if (activeRef.current) drawNow();
    };
    const drawNow = () => {
      rig?.apply({ ...readRef.current(), t, dt: 0 });
      controls.update();
      renderer.render(scene, camera);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    // render hanya saat kartu terlihat di layar
    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.01 });
    io.observe(wrap);

    let hudText = "";
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      t += dt;
      if (!visible || !activeRef.current) return;
      const st = readRef.current();
      rig?.apply({ ...st, t, dt });
      if (hudRef.current && st.hud !== hudText) {
        hudText = st.hud;
        hudRef.current.textContent = st.hud;
      }
      controls.autoRotate = autoRef.current;
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      rig?.restore(); // model cache dipakai lagi oleh mount berikutnya
      rig = null;
      holder.clear();
      renderer.dispose();
      renderer.forceContextLoss(); // browser hanya mengizinkan ~16 konteks WebGL
      renderer.domElement.remove();
      apiRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    apiRef.current?.setFamily(family);
  }, [family]);

  useEffect(() => {
    if (active) apiRef.current?.wake();
  }, [active]);

  return (
    <div className={"twin-3d" + (active ? "" : " is-off")} ref={wrapRef} aria-hidden={!active}>
      <span className="twin-3d-hud" ref={hudRef} />
      <div className="twin-3d-tools">
        <button type="button" className={"twin-3d-btn" + (autoRotate ? " on" : "")} onClick={() => setAutoRotate((v) => !v)} title="Putar otomatis">
          Putar
        </button>
        <button type="button" className="twin-3d-btn" onClick={() => apiRef.current?.reset()} title="Kembalikan sudut kamera">
          Reset kamera
        </button>
      </div>
      {loading && <div className="twin-3d-loading">Memuat model 3D…</div>}
      <span className="twin-3d-hint">Seret untuk memutar · scroll untuk zoom</span>
    </div>
  );
}
