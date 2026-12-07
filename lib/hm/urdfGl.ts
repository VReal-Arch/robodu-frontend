import { DEG2RAD, clamp, lerp } from "./kin";
import { type M4, mat4LookAt, mat4Mul, mat4Perspective } from "./mat4";
import type { Grounded, HmFrame, UrdfPack, ViewMode } from "./urdf";

// Renderer WebGL mentah untuk kembaran URDF humanoid (porting dari
// simulasi_urdf_irl.html). Shading flat dari turunan layar (dFdx/dFdy), sumbu Z ke atas.
// Ideal = kuning sinyal (target), aktual = teal (alat), seperti warna lab ROBODU.

export interface OrbitCam {
  azim: number;
  elev: number;
  dist: number;
  target: [number, number, number];
}
export type CamPreset = "iso" | "front" | "right" | "back" | "ankle";
export function camPreset(p: CamPreset, view: ViewMode): OrbitCam {
  switch (p) {
    case "front":
      return { azim: 0, elev: 0.16, dist: 0.8, target: [0, 0, 0.15] };
    case "right":
      return { azim: -1.57, elev: 0.15, dist: 0.62, target: [0, 0, 0.15] };
    case "back":
      return { azim: 3.14, elev: 0.2, dist: 0.8, target: [0, 0, 0.15] };
    case "ankle":
      return { azim: -0.75, elev: 0.14, dist: 0.28, target: [0.01, view === "split" ? -0.135 : 0, 0.055] };
    default:
      return { azim: 0.58, elev: 0.3, dist: 0.84, target: [0, 0, 0.15] };
  }
}

const BODY_LINKS = new Set(["base_link", "left_arm_pitch", "right_arm_pitch", "left_knee_pitch_5", "right_knee_pitch_6"]);
const PLUS1CM_LINKS = new Set(["left_knee_pitch_5", "right_knee_pitch_6"]);

const C_SIG: [number, number, number] = [0.949, 0.702, 0.239]; // --sig
const C_TEAL: [number, number, number] = [0.373, 0.827, 0.769]; // teal instrumen
const C_GRAPHITE: [number, number, number] = [0.2, 0.25, 0.27];
const C_GRAPHITE_2: [number, number, number] = [0.19, 0.28, 0.29];

const meshVS2 = `#version 300 es
in vec3 aPos; uniform mat4 uVP; uniform mat4 uModel; out vec3 vW;
void main(){ vec4 w = uModel * vec4(aPos,1.0); vW = w.xyz; gl_Position = uVP * w; }`;
const meshFS2 = `#version 300 es
precision highp float; in vec3 vW; uniform vec4 uColor; uniform vec3 uEye; out vec4 o;
void main(){
  vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); if(!gl_FrontFacing) N = -N;
  vec3 V = normalize(uEye - vW);
  vec3 L1 = normalize(vec3(0.62,-0.45,0.85)); vec3 L2 = normalize(vec3(-0.55,0.70,0.35));
  float d1 = max(dot(N,L1),0.0), d2 = max(dot(N,L2),0.0), hemi = 0.5 + 0.5*N.z;
  float spec = pow(max(dot(N, normalize(L1+V)),0.0),36.0)*0.26;
  float rim = pow(1.0 - max(dot(N,V),0.0),3.0)*0.14;
  o = vec4(uColor.rgb*(0.28+0.16*hemi+0.54*d1+0.22*d2) + vec3(spec+rim), uColor.a);
}`;
const meshVS1 = `attribute vec3 aPos; uniform mat4 uVP; uniform mat4 uModel; varying vec3 vW;
void main(){ vec4 w = uModel * vec4(aPos,1.0); vW = w.xyz; gl_Position = uVP * w; }`;
const meshFS1 = `#extension GL_OES_standard_derivatives : enable
precision highp float; varying vec3 vW; uniform vec4 uColor; uniform vec3 uEye;
void main(){
  vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); if(!gl_FrontFacing) N = -N;
  vec3 V = normalize(uEye - vW);
  vec3 L1 = normalize(vec3(0.62,-0.45,0.85)); vec3 L2 = normalize(vec3(-0.55,0.70,0.35));
  float d1 = max(dot(N,L1),0.0), d2 = max(dot(N,L2),0.0), hemi = 0.5 + 0.5*N.z;
  float spec = pow(max(dot(N, normalize(L1+V)),0.0),36.0)*0.26;
  gl_FragColor = vec4(uColor.rgb*(0.28+0.16*hemi+0.54*d1+0.22*d2) + vec3(spec), uColor.a);
}`;
const lineVS2 = `#version 300 es
in vec3 aPos; in vec4 aCol; uniform mat4 uVP; out vec4 vC; void main(){ vC = aCol; gl_Position = uVP*vec4(aPos,1.0); }`;
const lineFS2 = `#version 300 es
precision mediump float; in vec4 vC; out vec4 o; void main(){ o = vC; }`;
const lineVS1 = `attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uVP; varying vec4 vC; void main(){ vC = aCol; gl_Position = uVP*vec4(aPos,1.0); }`;
const lineFS1 = `precision mediump float; varying vec4 vC; void main(){ gl_FragColor = vC; }`;

type GL = WebGLRenderingContext | WebGL2RenderingContext;
interface GpuMesh {
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  n: number;
}

export class UrdfRenderer {
  private gl: GL;
  private gl2: boolean;
  private meshProg!: WebGLProgram;
  private lineProg!: WebGLProgram;
  private mLoc!: { aPos: number; uVP: WebGLUniformLocation | null; uModel: WebGLUniformLocation | null; uColor: WebGLUniformLocation | null; uEye: WebGLUniformLocation | null };
  private lLoc!: { aPos: number; aCol: number; uVP: WebGLUniformLocation | null };
  private gridVbo!: WebGLBuffer;
  private gridCount = 0;
  private dynVbo!: WebGLBuffer;
  private meshes = new Map<string, GpuMesh>();
  private pack: UrdfPack | null = null;
  lost = false;
  /** Tinggi (px CSS) yang tertutup overlay di atas dan HUD di bawah kanvas. */
  insetTop = 0;
  insetBottom = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const opts: WebGLContextAttributes = { antialias: true, alpha: false, preserveDrawingBuffer: false };
    const g2 = canvas.getContext("webgl2", opts);
    const g = g2 ?? canvas.getContext("webgl", opts);
    if (!g) throw new Error("WebGL tidak tersedia");
    this.gl = g;
    this.gl2 = !!g2;
    if (!this.gl2) (g as WebGLRenderingContext).getExtension("OES_standard_derivatives");
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    this.init();
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };
  private onRestored = () => {
    this.lost = false;
    this.meshes.clear();
    this.init();
    if (this.pack) this.upload(this.pack);
  };

  private compile(type: number, src: string) {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.error("[urdf] shader:", gl.getShaderInfoLog(sh));
    return sh;
  }
  private program(vs: string, fs: string) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    gl.attachShader(p, this.compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this.compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    return p;
  }

  private init() {
    const gl = this.gl;
    this.meshProg = this.program(this.gl2 ? meshVS2 : meshVS1, this.gl2 ? meshFS2 : meshFS1);
    this.mLoc = {
      aPos: gl.getAttribLocation(this.meshProg, "aPos"),
      uVP: gl.getUniformLocation(this.meshProg, "uVP"),
      uModel: gl.getUniformLocation(this.meshProg, "uModel"),
      uColor: gl.getUniformLocation(this.meshProg, "uColor"),
      uEye: gl.getUniformLocation(this.meshProg, "uEye"),
    };
    this.lineProg = this.program(this.gl2 ? lineVS2 : lineVS1, this.gl2 ? lineFS2 : lineFS1);
    this.lLoc = {
      aPos: gl.getAttribLocation(this.lineProg, "aPos"),
      aCol: gl.getAttribLocation(this.lineProg, "aCol"),
      uVP: gl.getUniformLocation(this.lineProg, "uVP"),
    };
    // lantai: kotak 40 mm, garis mayor tiap 200 mm, sumbu +X merah (depan) & +Y hijau (kiri)
    const v: number[] = [];
    const line = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, c: number[]) =>
      v.push(x1, y1, z1, c[0], c[1], c[2], c[3], x2, y2, z2, c[0], c[1], c[2], c[3]);
    for (let i = -12; i <= 12; i++) {
      const p = i * 0.04;
      const c = i % 5 === 0 ? [0.3, 0.45, 0.43, 1] : [0.17, 0.3, 0.29, 1];
      line(p, -0.48, 0, p, 0.48, 0, c);
      line(-0.48, p, 0, 0.48, p, 0, c);
    }
    line(0, 0, 0.0006, 0.16, 0, 0.0006, [0.95, 0.36, 0.36, 1]);
    line(0, 0, 0.0006, 0, 0.16, 0.0006, [0.36, 0.86, 0.55, 1]);
    this.gridVbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    this.gridCount = v.length / 7;
    this.dynVbo = gl.createBuffer()!;
  }

  upload(pack: UrdfPack) {
    this.pack = pack;
    const gl = this.gl;
    for (const m of pack.meshes) {
      const vbo = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, m.pos, gl.STATIC_DRAW);
      const ibo = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      this.meshes.set(m.link, { vbo, ibo, n: m.idx.length });
    }
  }

  private drawRobot(T: Record<string, M4>, style: "ideal" | "actual" | "ghost", t: number, highlight: boolean) {
    const gl = this.gl, L = this.mLoc;
    for (const [link, gm] of this.meshes) {
      const M = T[link];
      if (!M) continue;
      let col: number[];
      const body = BODY_LINKS.has(link);
      const plus = highlight && PLUS1CM_LINKS.has(link);
      if (style === "ideal") {
        if (plus) {
          const g = 0.5 + 0.5 * Math.sin(t * 4.5);
          col = [lerp(C_SIG[0], 1.0, g), lerp(C_SIG[1], 0.95, g), lerp(C_SIG[2], 0.8, g), 1];
        } else col = body ? [...C_SIG, 1] : [...C_GRAPHITE, 1];
      } else if (style === "actual") {
        col = plus ? [1.0, 0.86, 0.5, 1] : body ? [...C_TEAL, 1] : [...C_GRAPHITE_2, 1];
      } else {
        col = [C_TEAL[0], C_TEAL[1], C_TEAL[2], 0.4];
      }
      gl.uniformMatrix4fv(L.uModel, false, M);
      gl.uniform4fv(L.uColor, col);
      gl.bindBuffer(gl.ARRAY_BUFFER, gm.vbo);
      gl.enableVertexAttribArray(L.aPos);
      gl.vertexAttribPointer(L.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gm.ibo);
      gl.drawElements(gl.TRIANGLES, gm.n, gl.UNSIGNED_SHORT, 0);
    }
  }

  private footLines(out: number[], g: Grounded, c: number[]) {
    const order = [0, 1, 3, 2, 0];
    for (const corners of [g.cornersL, g.cornersR]) {
      for (let i = 0; i < 4; i++) {
        const a = corners[order[i]], d = corners[order[i + 1]];
        out.push(a[0], a[1], 0.0015, c[0], c[1], c[2], 0.85, d[0], d[1], 0.0015, c[0], c[1], c[2], 0.85);
      }
    }
    const [cx, cy, cz] = g.comWorld;
    const w = [0.95, 0.97, 0.96];
    out.push(cx - 0.012, cy, 0.002, w[0], w[1], w[2], 1, cx + 0.012, cy, 0.002, w[0], w[1], w[2], 1);
    out.push(cx, cy - 0.012, 0.002, w[0], w[1], w[2], 1, cx, cy + 0.012, 0.002, w[0], w[1], w[2], 1);
    out.push(cx, cy, 0.002, w[0], w[1], w[2], 0.5, cx, cy, cz, w[0], w[1], w[2], 0.5);
  }

  /** Ukuran kanvas mengikuti CSS; kembalikan false kalau elemen tersembunyi. */
  private fit(): boolean {
    const c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(c.clientWidth * dpr), h = Math.floor(c.clientHeight * dpr);
    if (w < 2 || h < 2) return false;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return true;
  }

  draw(frame: HmFrame | null, cam: OrbitCam, view: ViewMode, tSec: number, highlight: boolean, bg: [number, number, number]) {
    if (this.lost || !this.fit()) return;
    const gl = this.gl, c = this.canvas;
    gl.viewport(0, 0, c.width, c.height);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    // Preset kamera dirancang untuk panggung melebar. Di layar potret (ponsel) FOV horizontal
    // menyempit, jadi mundurkan kamera sebanding supaya dua robot tetap muat berdampingan.
    // Overlay kontrol (atas) dan HUD (bawah) menutupi sebagian kanvas: robot dibingkai di
    // ruang yang benar-benar kosong (kamera mundur bila ruangnya pendek, lensa digeser ke tengahnya).
    const aspect = c.width / c.height;
    const cssH = Math.max(1, c.clientHeight);
    const top = Math.min(this.insetTop, cssH * 0.45), bottom = Math.min(this.insetBottom, cssH * 0.45);
    const free = 1 - (top + bottom) / cssH;
    const dist = cam.dist * Math.max(1, (view === "split" ? 0.88 : 0.6) / aspect, 0.66 / free);
    const eye = [
      cam.target[0] + dist * Math.cos(cam.elev) * Math.cos(cam.azim),
      cam.target[1] + dist * Math.cos(cam.elev) * Math.sin(cam.azim),
      cam.target[2] + dist * Math.sin(cam.elev),
    ];
    const P = mat4Perspective(40 * DEG2RAD, aspect, 0.02, 6.0);
    P[9] = (top - bottom) / cssH; // geser lensa vertikal (NDC), tanpa mengubah sudut pandang
    const VP = mat4Mul(P, mat4LookAt(eye, cam.target, [0, 0, 1]));

    // 1. lantai
    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(this.lLoc.uVP, false, VP);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridVbo);
    gl.enableVertexAttribArray(this.lLoc.aPos);
    gl.vertexAttribPointer(this.lLoc.aPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(this.lLoc.aCol);
    gl.vertexAttribPointer(this.lLoc.aCol, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.LINES, 0, this.gridCount);
    if (!frame || this.meshes.size === 0) return;

    // 2. jejak telapak + proyeksi CoM
    const dyn: number[] = [];
    this.footLines(dyn, frame.ideal, C_SIG);
    if (view !== "ideal") this.footLines(dyn, frame.actual, C_TEAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dyn), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(this.lLoc.aPos, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(this.lLoc.aCol, 4, gl.FLOAT, false, 28, 12);
    gl.drawArrays(gl.LINES, 0, dyn.length / 7);
    gl.disableVertexAttribArray(this.lLoc.aCol);

    // 3. mesh
    gl.useProgram(this.meshProg);
    gl.uniformMatrix4fv(this.mLoc.uVP, false, VP);
    gl.uniform3fv(this.mLoc.uEye, eye);
    gl.disable(gl.BLEND);
    this.drawRobot(frame.ideal.T_world, "ideal", tSec, highlight);
    if (view === "split") this.drawRobot(frame.actual.T_world, "actual", tSec, highlight);
    else if (view === "overlay") {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      this.drawRobot(frame.actual.T_world, "ghost", tSec, highlight);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }

  dispose() {
    const gl = this.gl;
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    for (const m of this.meshes.values()) {
      gl.deleteBuffer(m.vbo);
      gl.deleteBuffer(m.ibo);
    }
    this.meshes.clear();
    gl.deleteBuffer(this.gridVbo);
    gl.deleteBuffer(this.dynVbo);
    gl.deleteProgram(this.meshProg);
    gl.deleteProgram(this.lineProg);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** Orbit / geser / zoom kamera dengan mouse & sentuh. Kembalikan fungsi pelepas. */
export function bindOrbit(el: HTMLElement, cam: () => OrbitCam, onUser: () => void): () => void {
  let mode: "orbit" | "pan" | null = null;
  let lx = 0, ly = 0;
  const pts = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const down = (e: PointerEvent) => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      mode = null;
      return;
    }
    mode = e.button === 2 || e.shiftKey ? "pan" : "orbit";
    lx = e.clientX;
    ly = e.clientY;
  };
  const move = (e: PointerEvent) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = cam();
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0) c.dist = clamp(c.dist * (pinch / d), 0.18, 1.5);
      pinch = d;
      onUser();
      return;
    }
    if (!mode) return;
    const dx = e.clientX - lx, dy = e.clientY - ly;
    lx = e.clientX;
    ly = e.clientY;
    if (mode === "orbit") {
      c.azim -= dx * 0.008;
      c.elev = clamp(c.elev + dy * 0.007, -0.15, 1.42);
    } else {
      const s = c.dist * 0.0016;
      c.target[1] -= dx * Math.cos(c.azim) * s;
      c.target[0] += dx * Math.sin(c.azim) * s;
      c.target[2] = clamp(c.target[2] + dy * s, 0.02, 0.35);
    }
    onUser();
  };
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = 0;
    if (pts.size === 0) mode = null;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const c = cam();
    c.dist = clamp(c.dist * (1 + e.deltaY * 0.001), 0.18, 1.5);
    onUser();
  };
  const ctx = (e: Event) => e.preventDefault();
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("contextmenu", ctx);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    el.removeEventListener("wheel", wheel);
    el.removeEventListener("contextmenu", ctx);
  };
}
