// Pasteles trompe-l'œil modelados en 3D con three.js
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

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

/* ---------- piel translúcida (subsurface falso) ---------- */
function sss(mat, color, fuerza = 0.3, ao = false) {
  mat.onBeforeCompile = sh => {
    if (ao) {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAO;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAO = position.z;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAO;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.12, 1.0, smoothstep(-0.55, 0.75, vAO));");
    }
    sh.uniforms.uSSS = { value: new THREE.Color(color) };
    sh.uniforms.uSSSk = { value: fuerza };
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSSS; uniform float uSSSk;")
      .replace("#include <opaque_fragment>", `{
        vec3 vd = normalize(vViewPosition);
        float f = 1.0 - saturate(dot(normal, vd));
        outgoingLight += uSSS * uSSSk * (0.06 + 1.4 * pow(f, 3.0)) * diffuseColor.rgb;
      }
      #include <opaque_fragment>`);
  };
  return mat;
}

// recorte por mitad: cada mitad oculta lo que sobresale del plano de corte
function recortar(mesh, half, lado) {
  const base = new THREE.Plane(new THREE.Vector3(lado, 0, 0), 0);
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  mesh.material = mats.map(m => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.clippingPlanes = [new THREE.Plane()]; c.side = THREE.DoubleSide; return c; })[0];
  mesh.onBeforeRender = () => {
    const pl = mesh.material.clippingPlanes[0];
    // cerrado: sin recorte, así no se ve la costura
    if (Math.abs(half.position.x) < 1e-3) { pl.set(base.normal, 1e3); return; }
    half.updateWorldMatrix(true, false); pl.copy(base).applyMatrix4(half.matrixWorld);
  };
}

/* ---------- dos mitades con interior por capas ---------- */
// perfil(t) -> [r, y]; deformar(x,y,z) -> [x,y,z] (debe conservar x≈0 en la costura)
// capas: [[escala, color, puntitos?], ...] de fuera hacia dentro
function pintarCorte(poly, capas) {
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  poly.forEach(([u, v]) => { minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v); });
  const W = 512, H = Math.round(512 * (maxV - minV) / (maxU - minU)) || 512;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = Math.min(H, 1024);
  const g = cv.getContext("2d"), cu = (minU + maxU) / 2, cvv = (minV + maxV) / 2;
  const toX = u => (u - minU) / (maxU - minU) * cv.width, toY = v => (1 - (v - minV) / (maxV - minV)) * cv.height;
  for (const [s, color, puntos] of capas) {
    g.beginPath();
    poly.forEach(([u, v], i) => { const X = toX(cu + (u - cu) * s), Y = toY(cvv + (v - cvv) * s); i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath(); g.fillStyle = color; g.fill();
    if (puntos) {
      g.save(); g.clip();
      for (let i = 0; i < 1400; i++) { g.fillStyle = puntos; g.beginPath(); g.arc(Math.random() * cv.width, Math.random() * cv.height, Math.random() * 2.2 + .5, 0, 7); g.fill(); }
      g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, minU, maxU, minV, maxV };
}

function mitades({ perfil, pasos = 160, seg = 160, deformar, colorear, material, capas }) {
  const res = [];
  let corte = null;
  for (let h = 0; h < 2; h++) {
    const half = new THREE.Group();
    const geo = lathe(perfil, pasos, seg / 2, h * Math.PI, Math.PI);
    const p = geo.attributes.position;
    if (deformar) for (let i = 0; i < p.count; i++) { const [x, y, z] = deformar(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, x, y, z); }
    geo.computeVertexNormals();
    pintarVertices(geo, colorear);
    const piel = new THREE.Mesh(geo, material); half.add(piel);

    // costura: columna inicial (phi) y final (phi+π)
    const P = pasos + 1, N = seg / 2;
    const poly = [];
    for (let j = 0; j < P; j++) poly.push([p.getZ(j), p.getY(j)]);
    for (let j = P - 1; j >= 0; j--) poly.push([p.getZ(N * P + j), p.getY(N * P + j)]);
    if (!corte) corte = pintarCorte(poly, capas);
    const shape = new THREE.Shape(poly.map(([u, v]) => new THREE.Vector2(u, v)));
    const sg = new THREE.ShapeGeometry(shape, 1);
    const sp = sg.attributes.position, uv = sg.attributes.uv;
    for (let i = 0; i < sp.count; i++) {
      const u = sp.getX(i), v = sp.getY(i);
      uv.setXY(i, (u - corte.minU) / (corte.maxU - corte.minU), (v - corte.minV) / (corte.maxV - corte.minV));
      sp.setXYZ(i, h ? 0.002 : -0.002, v, u);
    }
    sg.computeVertexNormals();
    const quiere = h ? 1 : -1; // mitad A (x≥0) mira a -x, mitad B a +x
    if (Math.sign(sg.attributes.normal.getX(0)) !== quiere) {
      const idx = sg.index.array; for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; }
      sg.computeVertexNormals();
    }
    half.add(new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: corte.tex, roughness: 0.8 })));
    res.push(half);
  }
  return res;
}

// grupo con apertura animable: abrir(t) con t de 0 (cerrado) a 1 (abierto)
function montar(A, B, { sepA = 0.78, angA = 0.62, sepB = 0.78, angB = 0.62 } = {}) {
  const g = new THREE.Group(); g.add(A, B);
  g.userData.abrir = t => {
    const e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    A.position.x = sepA * e; A.rotation.y = angA * e;
    B.position.x = -sepB * e; B.rotation.y = -angB * e;
  };
  return g;
}

/* ---------- MANZANA ---------- */
function manzana() {
  const rojoOsc = new THREE.Color("#6e0a12"), rojo = new THREE.Color("#c0161f"), amar = new THREE.Color("#e8b33a");
  const [A, B] = mitades({
    perfil: t => {
      const th = t * Math.PI;
      let r = Math.sin(th) * (1 + 0.1 * -Math.cos(th)) * 1.02, y = -Math.cos(th) * 0.92;
      y -= 0.3 * Math.exp(-(((Math.PI - th) / 0.38) ** 2)); y += 0.14 * Math.exp(-((th / 0.32) ** 2));
      return [r, y];
    },
    deformar: (x, y, z) => {
      const a = Math.atan2(z, x);
      const k = 1 + 0.025 * Math.cos(a * 5) * smooth(-0.9, 0.2, -y) + 0.02 * (fbm(x * 2, y * 2, z * 2) - 0.5);
      return [x * k, y, z * k];
    },
    colorear: (x, y, z, c) => {
      const a = Math.atan2(z, x), vetas = 0.5 + 0.5 * Math.sin(a * 38 + fbm(x * 3, y * 3, z * 3) * 9), n = fbm(x * 2.5 + 3, y * 2.5, z * 2.5);
      c.copy(rojo).lerp(rojoOsc, smooth(0.1, 1, -y) * 0.6 + vetas * 0.15);
      c.lerp(amar, smooth(0.55, 0.85, n) * 0.55 * smooth(-0.6, 0.6, y) * (0.6 + vetas * 0.4));
    },
    material: sss(cobertura({ bumpMap: texturaPoros(2500, 1), bumpScale: 0.6 }), "#ff2a2a", 0.35),
    capas: [[1, "#b3121b"], [0.96, "#f8f0e2"], [0.8, "#e3c084", "rgba(150,95,40,.35)"], [0.64, "#f8f0e2"], [0.52, "#c47a2a"], [0.36, "#ecca86", "rgba(190,130,50,.5)"]]
  });
  A.add(tallo([[0, 0.5, 0], [0.02, 0.75, 0], [0.1, 0.98, 0.02]], 0.04));
  const h = hoja("#4f7a2c", 0.75, 0.3); h.position.set(0.08, 0.86, 0); h.rotation.set(-0.3, 0.4, -1.1); A.add(h);
  return montar(A, B);
}

/* ---------- LIMÓN ---------- */
function perfilLimon(t) {
  const y = lerp(-1.32, 1.32, t), s = y / 1.32;
  let r = 0.74 * Math.pow(Math.max(0, 1 - s * s), 0.58);
  r *= 1 - 0.32 * Math.exp(-(((1 - Math.abs(s)) / 0.13) ** 2)) * smooth(0.6, 0.85, Math.abs(s));
  return [r, y];
}
function limon() {
  const am = new THREE.Color("#f4d21c"), amOsc = new THREE.Color("#dcae0c"), verde = new THREE.Color("#9aa62a");
  const [A, B] = mitades({
    perfil: perfilLimon, pasos: 200, seg: 180,
    deformar: (x, y, z) => { const k = 1 + 0.018 * (fbm(x * 9, y * 9, z * 9) - 0.5); return [x * k, y, z * k]; },
    colorear: (x, y, z, c) => { c.copy(am).lerp(amOsc, fbm(x * 3, y * 3, z * 3) * 0.45); c.lerp(verde, smooth(1.05, 1.3, Math.abs(y)) * 0.7); },
    material: sss(cobertura({ roughness: 0.38, clearcoat: 0.7, bumpMap: texturaPoros(14000, 1.6), bumpScale: 1.2 }), "#ffd23a", 0.25),
    capas: [[1, "#f1c51c"], [0.95, "#fbf3df"], [0.8, "#e9c98a", "rgba(160,110,50,.35)"], [0.62, "#fbf3df"], [0.52, "#f7d846"], [0.3, "#fbe27a"]]
  });
  const g = montar(A, B, { sepA: 0.55, angA: 1.15, sepB: 0, angB: 0 });
  g.rotation.z = Math.PI / 2;
  const wrap = new THREE.Group(); wrap.add(g); wrap.rotation.y = 0.35;
  wrap.userData.abrir = g.userData.abrir;
  return wrap;
}

/* ---------- MELOCOTÓN ---------- */
function melocoton() {
  const base = new THREE.Color("#f4a84a"), crema = new THREE.Color("#f7cf7a"), rubor = new THREE.Color("#c9363e"), osc = new THREE.Color("#8e1d2c");
  const [A, B] = mitades({
    perfil: t => {
      const th = t * Math.PI; let y = -Math.cos(th) * 0.96, r = Math.sin(th) * 1.02;
      y -= 0.2 * Math.exp(-(((Math.PI - th) / 0.3) ** 2));
      return [r, y];
    },
    pasos: 180, seg: 200,
    deformar: (x, y, z) => {
      const surco = -0.09 * Math.exp(-((x / 0.11) ** 2)) * smooth(-0.6, 0.3, z / 1.02);
      const k = 1 + surco + 0.015 * (fbm(x * 2, y * 2, z * 2) - 0.5);
      return [x * k, y, z * k];
    },
    colorear: (x, y, z, c) => {
      const n = fbm(x * 2 + 5, y * 2, z * 2), sol = smooth(-0.4, 0.9, x * 0.5 + y * 0.4 + z * 0.6 + (n - 0.5));
      c.copy(crema).lerp(base, 0.6 + (n - 0.5) * 0.4).lerp(rubor, sol * 0.85).lerp(osc, smooth(0.75, 1, sol + n * 0.3) * 0.4);
    },
    material: sss(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffd9c4"), clearcoat: 0.15, bumpMap: texturaPoros(20000, 0.7), bumpScale: 0.4 }), "#ff8a5a", 0.35),
    capas: [[1, "#e98a45"], [0.96, "#fbf1e6"], [0.8, "#e8cfa0", "rgba(160,110,60,.3)"], [0.64, "#f6ead8"], [0.46, "#f0a345", "rgba(200,80,40,.45)"]]
  });
  A.add(tallo([[0, 0.72, 0], [0, 0.84, 0.02]], 0.04));
  const h = hoja("#476f25", 0.85, 0.26, 0.25); h.position.set(0.02, 0.8, 0.03); h.rotation.set(-0.7, 0.3, -0.9); A.add(h);
  return montar(A, B);
}

/* ---------- AVELLANA ---------- */
function avellana() {
  const mar = new THREE.Color("#7a4320"), marClaro = new THREE.Color("#a8642e"), base = new THREE.Color("#c9a57a"), punta = new THREE.Color("#4a2612");
  const [A, B] = mitades({
    perfil: t => {
      const th = t * Math.PI; let r = Math.sin(th), y = -Math.cos(th);
      if (th > Math.PI * 0.55) { const k = (th - Math.PI * 0.55) / (Math.PI * 0.45); r *= 1 - 0.35 * k * k; y += 0.25 * k * k; }
      y = y < -0.6 ? -0.6 - (y + 0.6) * 0.25 : y;
      return [r, y];
    },
    deformar: (x, y, z) => {
      const a = Math.atan2(z, x), k = 1 + 0.004 * Math.sin(a * 18 + y * 3) + 0.025 * (fbm(x * 3, y * 3, z * 3) - 0.5);
      return [x * k, y, z * k];
    },
    colorear: (x, y, z, c) => {
      const a = Math.atan2(z, x), vetas = 0.5 + 0.5 * Math.sin(a * 26 + fbm(x * 4, y * 4, z * 4) * 6 + y * 2);
      c.copy(mar).lerp(marClaro, vetas * 0.3).lerp(punta, smooth(0.9, 1.2, y) * 0.7).lerp(base, smooth(-0.5, -0.6, y));
    },
    material: sss(cobertura({ roughness: 0.32 }), "#c46a2a", 0.12),
    capas: [[1, "#6b3a1b"], [0.95, "#b07a4f"], [0.78, "#8a5a2b", "rgba(230,190,120,.55)"], [0.6, "#c49064"], [0.42, "#a8642e"]]
  });
  return montar(A, B);
}

/* ---------- FRESA ---------- */
function perfilFresa(t) { const y = lerp(-1.1, 0.72, t), s = (y + 1.1) / 1.82; return [0.92 * Math.pow(s, 0.55) * Math.pow(1 - Math.pow(s, 6), 0.5), y]; }
function fresa() {
  const rojo = new THREE.Color("#c4131f"), osc = new THREE.Color("#7c0814"), claro = new THREE.Color("#f0805a");
  const [A, B] = mitades({
    perfil: perfilFresa,
    colorear: (x, y, z, c) => { c.copy(rojo).lerp(osc, fbm(x * 3, y * 3, z * 3) * 0.5).lerp(claro, smooth(0.45, 0.72, y) * 0.55); },
    material: sss(cobertura({ roughness: 0.22 }), "#ff2a3a", 0.35),
    capas: [[1, "#b8111c"], [0.95, "#fbf3e6"], [0.74, "#d22a3a"], [0.6, "#fbf3e6"], [0.42, "#e9445a", "rgba(255,220,200,.5)"]]
  });
  const semilla = new THREE.SphereGeometry(0.016, 8, 6); semilla.scale(1, 1.6, 0.6);
  const mat = new THREE.MeshPhysicalMaterial({ color: "#c9a23a", roughness: 0.35, clearcoat: 1 });
  const filas = 18, porFila = 26, mats = [[], []], d = new THREE.Object3D();
  for (let i = 0; i < filas; i++) for (let j = 0; j < porFila; j++) {
    const t = 0.08 + 0.82 * (i / (filas - 1)), [r, y] = perfilFresa(t), a = (j + (i % 2) * 0.5 + 0.25) / porFila * Math.PI * 2;
    d.position.set(Math.sin(a) * r * 0.975, y, Math.cos(a) * r * 0.975);
    d.lookAt(Math.sin(a) * r * 3, y, Math.cos(a) * r * 3); d.rotateX(Math.PI / 2); d.updateMatrix();
    mats[Math.sin(a) >= 0 ? 0 : 1].push(d.matrix.clone());
  }
  [A, B].forEach((half, k) => { const im = new THREE.InstancedMesh(semilla, mat, mats[k].length); mats[k].forEach((m, i) => im.setMatrixAt(i, m)); half.add(im); });
  for (let k = 0; k < 8; k++) {
    const h = hoja("#3e6b22", 0.7, 0.2, -0.35), a = (k / 8) * Math.PI * 2 + 0.2;
    h.position.set(0, 0.68, 0); h.rotation.set(-1.35, a, 0, "YXZ"); (Math.sin(a) >= 0 ? A : B).add(h);
  }
  A.add(tallo([[0.01, 0.68, 0], [0.04, 0.95, 0.02], [0.09, 1.08, 0]], 0.045, "#3e6b22"));
  return montar(A, B);
}


/* ---------- FRAMBUESA ---------- */
function perfilFrambuesa(t) {
  if (t < 0.8) {
    const u = t / 0.8;
    return [0.64 * Math.pow(Math.sin(Math.min(1, u * 1.45) * Math.PI / 2), 0.85) * (1 - 0.08 * u), -0.95 + u * 1.6];
  }
  const u = (t - 0.8) / 0.2, rTop = 0.64 * 0.92;
  return [rTop * (1 - u), 0.65 - 0.28 * Math.sin(u * Math.PI / 2)];
}
function frambuesa() {
  const rdT = t => 0.2 * (0.55 + 0.45 * smooth(0, 0.35, t));
  const [A, B] = mitades({
    perfil: t => { const [r, y] = perfilFrambuesa(t); return [r > 0 ? r + rdT(t) * 0.9 * Math.min(1, r / 0.15) : 0, y + (t > 0.8 ? 0.06 : 0)]; },
    colorear: (x, y, z, c) => c.set("#5a0812"),
    material: cobertura({ roughness: 0.5 }),
    capas: [[1, "#9c1222", "rgba(255,90,110,.35)"], [0.8, "#f7efe6"], [0.66, "#e3c58f", "rgba(150,95,40,.35)"], [0.52, "#f7efe6"], [0.42, "#c41e3a", "rgba(255,190,190,.55)"]]
  });

  // drupas: pequeñas esferas translúcidas sobre el núcleo
  const drupa = new THREE.SphereGeometry(1, 28, 20);
  const matD = sss(new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3, sheen: 0.3, sheenColor: new THREE.Color("#ff9a9a"), bumpMap: texturaPoros(6000, 0.8), bumpScale: 0.3 }), "#ff1f2e", 0.55, true);
  const datos = [[], []];
  const d = new THREE.Object3D(), col = new THREE.Color(), filas = 9;
  let semilla = 7; const rnd = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < filas; i++) {
    const t = 0.03 + 0.83 * (i / (filas - 1));
    const [r, y] = perfilFrambuesa(t), [r2, y2] = perfilFrambuesa(Math.min(0.999, t + 0.01));
    let nx = y2 - y, ny = -(r2 - r); const L = Math.hypot(nx, ny); nx /= L; ny /= L;
    if (t > 0.78) { ny += 0.6; const L2 = Math.hypot(nx, ny); nx /= L2; ny /= L2; }
    const rd = rdT(t);
    const n = Math.max(4, Math.round((2 * Math.PI * (Math.max(r, 0.05) + rd * 0.5)) / (rd * 1.85)));
    for (let j = 0; j < n; j++) {
      const a = (j + rnd() * 0.08 + i * 0.5) / n * Math.PI * 2;
      const nrm = new THREE.Vector3(Math.sin(a) * nx, ny, Math.cos(a) * nx).normalize();
      const pos = new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r).addScaledVector(nrm, rd * 0.55);
      const k = rd * (0.9 + rnd() * 0.2);
      d.position.copy(pos); d.lookAt(pos.clone().add(nrm)); d.scale.set(k * 1.02, k, k * 0.9); d.updateMatrix();
      col.setHSL(0.983 + rnd() * 0.02, 0.88, 0.2 + rnd() * 0.06);
      datos[pos.x >= 0 ? 0 : 1].push({ m: d.matrix.clone(), c: col.clone(), pos, nrm, k });
    }
  }
  [A, B].forEach((half, h) => {
    const im = new THREE.InstancedMesh(drupa, matD, datos[h].length);
    datos[h].forEach((o, i) => { im.setMatrixAt(i, o.m); im.setColorAt(i, o.c); });
    im.receiveShadow = true;
    recortar(im, half, h ? -1 : 1);
    half.add(im);
    // pelillos dorados
    const pts = [], cols = [];
    datos[h].forEach(o => {
      if (rnd() > 0.45) return;
      const p0 = o.pos.clone().addScaledVector(o.nrm, o.k * 0.85);
      const dir = o.nrm.clone().add(new THREE.Vector3(rnd() - .5, rnd() - .3, rnd() - .5).multiplyScalar(1.2)).normalize();
      const curva = new THREE.QuadraticBezierCurve3(p0, p0.clone().addScaledVector(o.nrm, 0.07), p0.clone().addScaledVector(dir, 0.13 + rnd() * 0.06));
      const P = curva.getPoints(6);
      for (let q = 0; q < P.length - 1; q++) {
        pts.push(P[q].x, P[q].y, P[q].z, P[q + 1].x, P[q + 1].y, P[q + 1].z);
        const a1 = 1 - q / 6, a2 = 1 - (q + 1) / 6;
        cols.push(0.85 * a1, 0.72 * a1, 0.45 * a1, 0.85 * a2, 0.72 * a2, 0.45 * a2);
      }
    });
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    lg.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
    recortar(lines, half, h ? -1 : 1);
    half.add(lines);
  });
  return montar(A, B, { sepA: 0.7, angA: 0.62, sepB: 0.7, angB: 0.62 });
}

export const PASTELES = {
  frambuesa: { crear: frambuesa, nombre: "Frambuesa", sabor: "Confitura de frambuesa, ganache de vainilla y bizcocho de almendra." },
  manzana: { crear: manzana, nombre: "Manzana", sabor: "Caramelo de mantequilla salada, compota de manzana asada y bizcocho de vainilla." },
  limon: { crear: limon, nombre: "Limón", sabor: "Crema de limón, ganache de vainilla y bizcocho empapado en almíbar cítrico." },
  melocoton: { crear: melocoton, nombre: "Melocotón", sabor: "Melocotón de viña confitado, crema de almendra y mousse de té blanco." },
  avellana: { crear: avellana, nombre: "Avellana", sabor: "Praliné de avellana tostada, ganache de chocolate con leche y crujiente." },
  fresa: { crear: fresa, nombre: "Fresa", sabor: "Fresa fresca, gel de fresa y albahaca y mousse ligera de vainilla." }
};

/* ---------- escena cinematográfica ---------- */
const GrainShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.05 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uGrain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float v = smoothstep(0.95, 0.25, length((vUv - 0.5) * vec2(1.1, 1.0)));
      c.rgb *= mix(0.25, 1.0, v);
      c.rgb += (h(vUv * 1000.0 + uTime) - 0.5) * uGrain;
      gl_FragColor = c;
    }`
};

export function crearEscena(canvas, { tipo = "frambuesa", interactivo = false, ancho, alto, preserve = false, alCambiar } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: preserve });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.18;

  // luz principal cálida, contraluces y un relleno muy bajo
  const key = new THREE.SpotLight("#ffe7cf", 45, 0, 0.5, 0.95, 2);
  key.position.set(-3, 4.5, 4); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  scene.add(key);
  const rim1 = new THREE.DirectionalLight("#fff1e0", 3.2); rim1.position.set(-3, 2.5, -5); scene.add(rim1);
  const rim2 = new THREE.DirectionalLight("#cfe0ff", 2.0); rim2.position.set(4, 1, -4); scene.add(rim2);
  const fill = new THREE.DirectionalLight("#ffffff", 0.18); fill.position.set(2, -1, 5); scene.add(fill);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
  const DIST = 7.2, ALTURA = 0.22;
  camera.position.set(0, Math.sin(ALTURA) * DIST, Math.cos(ALTURA) * DIST);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.16, 0.5, 0.93);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grain = new ShaderPass(GrainShader);
  composer.addPass(grain);

  let pastel, controls = null, apertura = 0, objetivo = 0;
  const target = new THREE.Vector3(0, 0, 0);

  function poner(t) {
    if (pastel) scene.remove(pastel);
    pastel = PASTELES[t].crear();
    pastel.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const box = new THREE.Box3().setFromObject(pastel), c = box.getCenter(new THREE.Vector3());
    pastel.position.sub(c);
    key.target = pastel;
    scene.add(pastel);
    apertura = objetivo = 0; pastel.userData.abrir(0);
  }

  function abrir(estado = objetivo === 0) {
    objetivo = estado ? 1 : 0;
    alCambiar && alCambiar(estado);
  }

  let ultimaInteraccion = -1e9;
  if (interactivo) {
    controls = new OrbitControls(camera, canvas);
    controls.enableZoom = false; controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.06;
    controls.minPolarAngle = 0.5; controls.maxPolarAngle = 2.2;
    controls.target.copy(target);
    controls.addEventListener("start", () => { ultimaInteraccion = performance.now(); arrastrando = true; });
    controls.addEventListener("end", () => { ultimaInteraccion = performance.now(); arrastrando = false; });
    let ini = null, arrastrando = false;
    canvas.addEventListener("pointerdown", e => { ini = [e.clientX, e.clientY]; });
    canvas.addEventListener("pointerup", e => {
      if (ini && Math.hypot(e.clientX - ini[0], e.clientY - ini[1]) < 6) abrir();
      ini = null;
    });
  }
  poner(tipo);

  function ajustar() {
    const w = ancho || canvas.clientWidth, h = alto || canvas.clientHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  ajustar();

  const render = (time = 0) => { grain.uniforms.uTime.value = time % 100; composer.render(); };

  // plano "de cine": órbita lenta, ligera subida y bajada y acercamiento
  const reel = time => {
    const t = time / 1000;
    return { theta: t * 0.16, phi: Math.PI / 2 - ALTURA - 0.12 * Math.sin(t * 0.23), radius: DIST * (1 - 0.1 * Math.sin(t * 0.17)) };
  };

  let ultimo = performance.now();
  if (interactivo) {
    window.addEventListener("resize", ajustar);
    const s = new THREE.Spherical();
    let base = 0; // desfase para que el reel continúe desde donde lo dejó el usuario
    renderer.setAnimationLoop(now => {
      const dt = Math.min(0.05, (now - ultimo) / 1000); ultimo = now;
      if (apertura !== objetivo) {
        apertura = objetivo > apertura ? Math.min(1, apertura + dt / 1.2) : Math.max(0, apertura - dt / 0.9);
        pastel.userData.abrir(apertura);
      }
      s.setFromVector3(camera.position.clone().sub(controls.target));
      const quieto = now - ultimaInteraccion > 2500;
      if (objetivo === 1) {
        let dθ = Math.atan2(Math.sin(-s.theta), Math.cos(-s.theta));
        s.theta += dθ * Math.min(1, dt * 2.5);
        s.phi += (Math.PI / 2 - ALTURA - s.phi) * Math.min(1, dt * 2.5);
        s.radius += (DIST * 1.3 - s.radius) * Math.min(1, dt * 2.5);
        camera.position.setFromSpherical(s).add(controls.target);
      } else if (quieto) {
        const r = reel(now);
        base += dt * 0.16;
        s.theta += dt * 0.16;
        s.phi += (r.phi - s.phi) * Math.min(1, dt * 1.5);
        s.radius += (r.radius - s.radius) * Math.min(1, dt * 1.5);
        camera.position.setFromSpherical(s).add(controls.target);
      }
      controls.update();
      render(now);
    });
  }

  // para renders estáticos
  const fijarApertura = (t, angulo = 0.5) => {
    apertura = objetivo = t; pastel.userData.abrir(t);
    const sp = new THREE.Spherical(DIST * (1 + 0.3 * t), Math.PI / 2 - ALTURA, t ? 0 : angulo);
    camera.position.setFromSpherical(sp); camera.lookAt(target);
  };
  return { poner, render, abrir, fijarApertura, renderer, camera };
}
