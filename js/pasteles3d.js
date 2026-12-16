// Pasteles trompe-l'œil modelados en 3D con three.js
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/* ---------- utilidades ---------- */
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); }
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  let r = 0;
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
    r += hash(ix + a, iy + b, iz + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  }
  return r;
}
const fbm = (x, y, z) => noise3(x, y, z) * 0.6 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.1;

// Textura de poros/rugosidad para la piel (bump map)
function texturaPoros(densidad = 9000, tam = 1.4, fondo = 128) {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = `rgb(${fondo},${fondo},${fondo})`; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < densidad; i++) {
    const v = Math.random() < 0.5 ? 90 : 170;
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.beginPath(); g.arc(Math.random() * 512, Math.random() * 512, Math.random() * tam + 0.3, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  return t;
}

function lathe(fn, pasos = 160, seg = 160, phiStart = 0, phiLength = Math.PI * 2) {
  const pts = [];
  for (let i = 0; i <= pasos; i++) { const [r, y] = fn(i / pasos); pts.push(new THREE.Vector2(Math.max(r, 0), y)); }
  return new THREE.LatheGeometry(pts, seg, phiStart, phiLength);
}

function pintarVertices(geo, fn) {
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(p.getX(i), p.getY(i), p.getZ(i), c);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
}

function hoja(color = "#3f6b2a", largo = 0.9, ancho = 0.34, curva = 0.35) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(ancho, largo * 0.25, ancho * 0.8, largo * 0.75, 0, largo);
  s.bezierCurveTo(-ancho * 0.8, largo * 0.75, -ancho, largo * 0.25, 0, 0);
  const g = new THREE.ShapeGeometry(s, 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, curva * (y / largo) ** 2 + Math.abs(x) * 0.25);
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({
    color, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, side: THREE.DoubleSide
  }));
}

function tallo(puntos, radio = 0.035, color = "#4a2c1a") {
  const curva = new THREE.CatmullRomCurve3(puntos.map(p => new THREE.Vector3(...p)));
  return new THREE.Mesh(new THREE.TubeGeometry(curva, 32, radio, 12),
    new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, clearcoat: 0.4 }));
}

const cobertura = (extra = {}) => new THREE.MeshPhysicalMaterial({
  vertexColors: true, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12, ...extra
});

/* ---------- MANZANA ---------- */
function manzana() {
  const g = new THREE.Group();
  const geo = lathe(t => {
    const th = t * Math.PI;
    let r = Math.sin(th) * (1 + 0.1 * -Math.cos(th)) * 1.02;
    let y = -Math.cos(th) * 0.92;
    y -= 0.3 * Math.exp(-(((Math.PI - th) / 0.38) ** 2));
    y += 0.14 * Math.exp(-((th / 0.32) ** 2));
    return [r, y];
  });
  // pequeños lóbulos
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    const k = 1 + 0.025 * Math.cos(a * 5) * smooth(-0.9, 0.2, -y) + 0.02 * (fbm(x * 2, y * 2, z * 2) - 0.5);
    p.setXYZ(i, x * k, y, z * k);
  }
  geo.computeVertexNormals();
  const rojoOsc = new THREE.Color("#6e0a12"), rojo = new THREE.Color("#c0161f"), amar = new THREE.Color("#e8b33a");
  pintarVertices(geo, (x, y, z, c) => {
    const a = Math.atan2(z, x);
    const vetas = 0.5 + 0.5 * Math.sin(a * 38 + fbm(x * 3, y * 3, z * 3) * 9);
    const n = fbm(x * 2.5 + 3, y * 2.5, z * 2.5);
    c.copy(rojo).lerp(rojoOsc, smooth(0.1, 1, -y) * 0.6 + vetas * 0.15);
    c.lerp(amar, smooth(0.55, 0.85, n) * 0.55 * smooth(-0.6, 0.6, y) * (0.6 + vetas * 0.4));
  });
  const m = new THREE.Mesh(geo, cobertura({ bumpMap: texturaPoros(2500, 1), bumpScale: 0.6 }));
  g.add(m);
  g.add(tallo([[0, 0.5, 0], [0.02, 0.75, 0], [0.1, 0.98, 0.02]], 0.04));
  const h = hoja("#4f7a2c", 0.75, 0.3); h.position.set(0.08, 0.86, 0); h.rotation.set(-0.3, 0.4, -1.1); g.add(h);
  return g;
}

/* ---------- LIMÓN ---------- */
function perfilLimon(t) {
  const y = lerp(-1.32, 1.32, t), s = y / 1.32;
  let r = 0.74 * Math.pow(Math.max(0, 1 - s * s), 0.58);
  r *= 1 - 0.32 * Math.exp(-(((1 - Math.abs(s)) / 0.13) ** 2)) * smooth(0.6, 0.85, Math.abs(s));
  return [r, y];
}
function limon(cortado = false) {
  const g = new THREE.Group(), inner = new THREE.Group();
  const geo = lathe(perfilLimon, 200, 180, 0, cortado ? Math.PI : Math.PI * 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.018 * (fbm(x * 9, y * 9, z * 9) - 0.5);
    p.setXYZ(i, x * k, y, z * k);
  }
  geo.computeVertexNormals();
  const am = new THREE.Color("#f4d21c"), amOsc = new THREE.Color("#dcae0c"), verde = new THREE.Color("#9aa62a");
  pintarVertices(geo, (x, y, z, c) => {
    c.copy(am).lerp(amOsc, fbm(x * 3, y * 3, z * 3) * 0.45);
    c.lerp(verde, smooth(1.05, 1.3, Math.abs(y)) * 0.7);
  });
  inner.add(new THREE.Mesh(geo, cobertura({ roughness: 0.38, clearcoat: 0.7, bumpMap: texturaPoros(14000, 1.6), bumpScale: 1.2 })));

  if (cortado) {
    // cara del corte con capas: cobertura, ganache, bizcocho, crema de limón
    const shape = new THREE.Shape(), N = 200;
    for (let i = 0; i <= N; i++) { const [r, y] = perfilLimon(i / N); i ? shape.lineTo(r, y) : shape.moveTo(r, y); }
    for (let i = N; i >= 0; i--) { const [r, y] = perfilLimon(i / N); shape.lineTo(-r, y); }
    const sg = new THREE.ShapeGeometry(shape, 1);
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 1024;
    const ctx = cv.getContext("2d");
    const capa = (esc, col, sy = esc) => {
      ctx.beginPath();
      for (let i = 0; i <= N; i++) { const [r, y] = perfilLimon(i / N); const X = 256 + r * esc * 340, Y = 512 - y * sy * 380; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
      for (let i = N; i >= 0; i--) { const [r, y] = perfilLimon(i / N); ctx.lineTo(256 - r * esc * 340, 512 - y * sy * 380); }
      ctx.fillStyle = col; ctx.fill();
    };
    capa(1, "#f1c51c"); capa(0.95, "#fbf3df", 0.97); capa(0.78, "#e9c98a", 0.84);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = "rgba(160,110,50,.35)"; ctx.fillRect(256 + (Math.random() - .5) * 400, 512 + (Math.random() - .5) * 700, 2, 2); }
    capa(0.6, "#fbf3df", 0.7); capa(0.5, "#f7d846", 0.62); capa(0.28, "#fbe27a", 0.4);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const uv = sg.attributes.uv, pp = sg.attributes.position;
    for (let i = 0; i < pp.count; i++) uv.setXY(i, (pp.getX(i) * 340 + 256) / 512, (pp.getY(i) * 380 + 512) / 1024);
    sg.rotateY(-Math.PI / 2);
    inner.add(new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, side: THREE.DoubleSide })));
    inner.rotation.y = Math.PI / 2;
  }
  g.add(inner);
  g.rotation.z = Math.PI / 2;
  const wrap = new THREE.Group(); wrap.add(g);
  if (cortado) { wrap.rotation.y = -0.55; wrap.rotation.x = 0.18; } else { wrap.rotation.y = 0.35; }
  return wrap;
}

/* ---------- MELOCOTÓN ---------- */
function melocoton() {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(1, 220, 180);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const surco = -0.09 * Math.exp(-((x / 0.11) ** 2)) * smooth(-0.6, 0.3, z);
    const k = 1 + surco + 0.015 * (fbm(x * 2, y * 2, z * 2) - 0.5);
    y *= 0.96; y -= 0.22 * Math.exp(-((Math.hypot(x, z) / 0.28) ** 2)) * (y > 0 ? 1 : 0);
    p.setXYZ(i, x * k, y, z * k * 1.04);
  }
  geo.computeVertexNormals();
  const base = new THREE.Color("#f4a84a"), crema = new THREE.Color("#f7cf7a"), rubor = new THREE.Color("#c9363e"), osc = new THREE.Color("#8e1d2c");
  pintarVertices(geo, (x, y, z, c) => {
    const n = fbm(x * 2 + 5, y * 2, z * 2);
    const sol = smooth(-0.4, 0.9, x * 0.5 + y * 0.4 + z * 0.6 + (n - 0.5));
    c.copy(crema).lerp(base, 0.6 + (n - 0.5) * 0.4).lerp(rubor, sol * 0.85).lerp(osc, smooth(0.75, 1, sol + n * 0.3) * 0.4);
  });
  g.add(new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.62, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffd9c4"),
    clearcoat: 0.15, bumpMap: texturaPoros(20000, 0.7), bumpScale: 0.4
  })));
  g.add(tallo([[0, 0.7, 0], [0, 0.82, 0.02]], 0.04));
  const h = hoja("#476f25", 0.85, 0.26, 0.25); h.position.set(0, 0.8, 0.03); h.rotation.set(-0.7, 0.3, -0.9); g.add(h);
  return g;
}

/* ---------- AVELLANA ---------- */
function avellana() {
  const g = new THREE.Group();
  const geo = lathe(t => {
    const th = t * Math.PI;
    let r = Math.sin(th) * 1.0;
    let y = -Math.cos(th);
    if (th > Math.PI * 0.55) { const k = (th - Math.PI * 0.55) / (Math.PI * 0.45); r *= 1 - 0.35 * k * k; y += 0.25 * k * k; }
    y = y < -0.6 ? -0.6 - (y + 0.6) * 0.25 : y; // base achatada
    return [r, y];
  });
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    const k = 1 + 0.004 * Math.sin(a * 18 + y * 3) + 0.025 * (fbm(x * 3, y * 3, z * 3) - 0.5);
    p.setXYZ(i, x * k, y, z * k);
  }
  geo.computeVertexNormals();
  const mar = new THREE.Color("#7a4320"), marClaro = new THREE.Color("#a8642e"), base = new THREE.Color("#c9a57a"), punta = new THREE.Color("#4a2612");
  pintarVertices(geo, (x, y, z, c) => {
    const a = Math.atan2(z, x);
    const vetas = 0.5 + 0.5 * Math.sin(a * 26 + fbm(x * 4, y * 4, z * 4) * 6 + y * 2);
    c.copy(mar).lerp(marClaro, vetas * 0.3).lerp(punta, smooth(0.9, 1.2, y) * 0.7);
    c.lerp(base, smooth(-0.5, -0.6, y));
  });
  g.add(new THREE.Mesh(geo, cobertura({ roughness: 0.32 })));
  return g;
}

/* ---------- FRESA ---------- */
function perfilFresa(t) { const y = lerp(-1.1, 0.72, t), s = (y + 1.1) / 1.82; return [0.92 * Math.pow(s, 0.55) * Math.pow(1 - Math.pow(s, 6), 0.5), y]; }
function fresa() {
  const g = new THREE.Group();
  const geo = lathe(perfilFresa, 160, 160);
  geo.computeVertexNormals();
  const rojo = new THREE.Color("#c4131f"), osc = new THREE.Color("#7c0814"), claro = new THREE.Color("#f0805a");
  pintarVertices(geo, (x, y, z, c) => {
    c.copy(rojo).lerp(osc, fbm(x * 3, y * 3, z * 3) * 0.5).lerp(claro, smooth(0.45, 0.72, y) * 0.55);
  });
  g.add(new THREE.Mesh(geo, cobertura({ roughness: 0.22 })));
  // pepitas
  const semilla = new THREE.SphereGeometry(0.016, 8, 6); semilla.scale(1, 1.6, 0.6);
  const mat = new THREE.MeshPhysicalMaterial({ color: "#c9a23a", roughness: 0.35, clearcoat: 1 });
  const filas = 18, porFila = 26, inst = new THREE.InstancedMesh(semilla, mat, filas * porFila);
  const d = new THREE.Object3D(); let n = 0;
  for (let i = 0; i < filas; i++) for (let j = 0; j < porFila; j++) {
    const t = 0.08 + 0.82 * (i / (filas - 1)), [r, y] = perfilFresa(t), a = (j + (i % 2) * 0.5) / porFila * Math.PI * 2;
    d.position.set(Math.sin(a) * r * 0.975, y, Math.cos(a) * r * 0.975);
    d.lookAt(Math.sin(a) * r * 3, y, Math.cos(a) * r * 3); d.rotateX(Math.PI / 2);
    d.updateMatrix(); inst.setMatrixAt(n++, d.matrix);
  }
  g.add(inst);
  // cáliz
  for (let k = 0; k < 8; k++) {
    const h = hoja("#3e6b22", 0.7, 0.2, -0.35);
    const a = (k / 8) * Math.PI * 2;
    h.position.set(0, 0.68, 0); h.rotation.set(-1.35, a, 0, "YXZ"); g.add(h);
  }
  g.add(tallo([[0, 0.68, 0], [0.03, 0.95, 0.02], [0.08, 1.08, 0]], 0.045, "#3e6b22"));
  return g;
}

export const PASTELES = {
  manzana: { crear: manzana, nombre: "Manzana", sabor: "Compota de manzana asada, caramelo de mantequilla salada y bizcocho de vainilla." },
  limon: { crear: () => limon(false), nombre: "Limón", sabor: "Crema de limón, ganache de vainilla y bizcocho empapado en almíbar cítrico." },
  limonCorte: { crear: () => limon(true), nombre: "Limón · corte", sabor: "Así es por dentro: cobertura fina, ganache montada, bizcocho y corazón de crema de limón." },
  melocoton: { crear: melocoton, nombre: "Melocotón", sabor: "Melocotón de viña confitado, crema de almendra y mousse de té blanco." },
  avellana: { crear: avellana, nombre: "Avellana", sabor: "Praliné de avellana tostada, ganache de chocolate con leche y crujiente." },
  fresa: { crear: fresa, nombre: "Fresa", sabor: "Fresa fresca, gel de fresa y albahaca y mousse ligera de vainilla." }
};

/* ---------- escena ---------- */
export function crearEscena(canvas, { tipo = "manzana", interactivo = false, ancho, alto, preserve = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: preserve });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;

  const sol = new THREE.DirectionalLight("#fff4e6", 2.4);
  sol.position.set(3, 6, 4); sol.castShadow = true;
  sol.shadow.mapSize.set(2048, 2048); sol.shadow.radius = 14; sol.shadow.blurSamples = 20;
  Object.assign(sol.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 20 });
  scene.add(sol);
  const relleno = new THREE.DirectionalLight("#ffe1d0", 0.6); relleno.position.set(-4, 2, -2); scene.add(relleno);

  const suelo = new THREE.Mesh(new THREE.CircleGeometry(7, 64), new THREE.ShadowMaterial({ opacity: 0.16 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; scene.add(suelo);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  camera.position.set(0, 2.2, 7);

  let pastel;
  function poner(t) {
    if (pastel) scene.remove(pastel);
    pastel = PASTELES[t].crear();
    pastel.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    const box = new THREE.Box3().setFromObject(pastel);
    pastel.position.y = -box.min.y;
    const centro = (box.max.y - box.min.y) / 2;
    camera.lookAt(0, centro, 0);
    if (controls) { controls.target.set(0, centro, 0); controls.update(); }
    scene.add(pastel);
  }

  let controls = null;
  if (interactivo) {
    controls = new OrbitControls(camera, canvas);
    controls.enableZoom = false; controls.enablePan = false; controls.enableDamping = true;
    controls.autoRotate = true; controls.autoRotateSpeed = 1.2;
    controls.minPolarAngle = 0.6; controls.maxPolarAngle = 1.45;
  }
  poner(tipo);

  function ajustar() {
    const w = ancho || canvas.clientWidth, h = alto || canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  ajustar();

  const render = () => renderer.render(scene, camera);
  if (interactivo) {
    window.addEventListener("resize", ajustar);
    renderer.setAnimationLoop(() => { controls.update(); render(); });
  }
  return { poner, render, renderer, camera };
}
