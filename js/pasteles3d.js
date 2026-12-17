// Pasteles trompe-l'œil modelados en 3D con three.js
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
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
  vertexColors: true, roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.25, ior: 1.4, ...extra
});

// calidad: en móvil se generan menos pelillos y se quitan efectos caros
const MOVIL = typeof matchMedia !== "undefined" && (matchMedia("(pointer: coarse)").matches || innerWidth < 760);
const CALIDAD = { pelusa: MOVIL ? 0.4 : 1 };
export const REGISTRO = [];
// dirección (hacia la luz, en espacio de cámara) y color equivalente de cada caja de luz
const LUZ_U = {
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uKeyCol: { value: new THREE.Color() },
  uRimDir: { value: new THREE.Vector3(0, 0, -1) }, uRimCol: { value: new THREE.Color() },
  uFillDir: { value: new THREE.Vector3(1, 0, 0) }, uFillCol: { value: new THREE.Color() },
  uRes: { value: new THREE.Vector2(1000, 1000) }
}; // ajustes de piel de la fruta actual (para afinar)

/* ---------- piel translúcida según el grosor ----------
   Para cada luz se calcula cuánta "carne" cruza (cuerda de la forma, casi esférica)
   y cuánta luz sale por el otro lado: el rojo atraviesa mucho más que el verde y el azul.
   Además: luz que se ve a través de los bordes finos y brillo interior de las bolitas. */
function piel(mat, {
  carne = "#d0401f", radio = 1, profundidad = [0.22, 0.022, 0.013], atravesar = 1, bordes = 1, interior = 0,
  esfera = false, ao = false, oscurecerBordes = 0.3, rebote = 0.04, relieve = 0, frecRelieve = 24
} = {}) {
  const u = {
    uCarne: { value: new THREE.Color(carne) },
    uProf: { value: new THREE.Vector3(...profundidad) },
    uK: { value: new THREE.Vector4(atravesar, bordes, interior, radio) },
    uK2: { value: new THREE.Vector4(oscurecerBordes, rebote, relieve, frecRelieve) }
  };
  REGISTRO.push(u);
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u, LUZ_U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vRad; varying float vAO; varying vec3 vNg; varying vec3 vLoc;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vAO = position.z; vLoc = position;
        ${esfera ? "vRad = length(instanceMatrix[0].xyz);" : "vRad = 1.0;"}`)
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvNg = normalize(transformedNormal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
uniform vec3 uCarne; uniform vec3 uProf; uniform vec4 uK; uniform vec4 uK2; uniform vec3 uKeyDir, uKeyCol, uRimDir, uRimCol, uFillDir, uFillCol; varying float vRad; varying float vAO; varying vec3 vNg; varying vec3 vLoc;
        float hRel(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float ruido3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hRel(i), hRel(i + vec3(1,0,0)), f.x), mix(hRel(i + vec3(0,1,0)), hRel(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hRel(i + vec3(0,0,1)), hRel(i + vec3(1,0,1)), f.x), mix(hRel(i + vec3(0,1,1)), hRel(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        if (uK2.z > 0.0) {
          vec3 pl = vLoc * uK2.w;
          float hr = (smoothstep(0.62, 0.88, ruido3(pl)) * 0.8 + ruido3(pl * 2.7 + 7.0) * 0.2) * uK2.z * vRad * 0.02;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(hr) * r1 + dFdy(hr) * r2);
          normal = normalize(abs(det) * normal - grad);
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          vec3 ngc = normalize(vNg) * (gl_FrontFacing ? 1.0 : -1.0);
          float nvc = saturate(dot(ngc, normalize(vViewPosition)));
          diffuseColor.rgb *= mix(1.0 - uK2.x, 1.0, pow(nvc, 0.7));
        }
        ${ao ? "float oclu = mix(0.08, 1.0, pow(smoothstep(-0.75, 0.85, vAO), 1.4)); diffuseColor.rgb *= oclu;" : "float oclu = 1.0;"}`)
      .replace("#include <opaque_fragment>", `{
        vec3 ng = normalize(vNg) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 V = normalize(vViewPosition);
        float nv = saturate(dot(ng, V));
        vec3 extra = vec3(0.0);
        vec3 tinte = uCarne * sqrt(max(diffuseColor.rgb, vec3(0.0)) * 2.0);
        for (int i = 0; i < 3; i++) {
          vec3 L = i == 0 ? uKeyDir : (i == 1 ? uRimDir : uFillDir);
          vec3 C = i == 0 ? uKeyCol : (i == 1 ? uRimCol : uFillCol);
          float nl = dot(ng, L);
          // grosor que cruza la luz hasta salir por este punto
          float grosor = max(0.0, -nl) * 2.0 * vRad * uK.w;
          vec3 T = exp(-grosor / uProf);
          float fase = mix(0.35, 1.0, pow(saturate(dot(V, -L)), 2.0));
          extra += C * tinte * T * smoothstep(0.0, 0.35, -nl) * fase * uK.x;
          // bordes finos vistos a contraluz o de lado
          extra += C * tinte * pow(1.0 - nv, 3.0) * saturate(0.35 - nl * 0.65) * uK.y;
          // luz que entra por delante y se difunde dentro (brillo interior)
          extra += C * mix(tinte, uCarne, 0.3) * pow(nv, 3.0) * saturate(nl * 0.5 + 0.5) * uK.z;
          // luz que rebota de una bolita a otra (rojo cálido en las zonas en sombra)
          extra += C * tinte * uK2.y;
        }
        outgoingLight += extra * oclu * RECIPROCAL_PI;
        // interior de una bolita cortada: carne jugosa en lugar de un hueco negro
        if (!gl_FrontFacing) outgoingLight = tinte * (uKeyCol * 0.35 + uFillCol) * RECIPROCAL_PI;
      }
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => "piel" + (esfera ? 1 : 0) + (ao ? 1 : 0);
  return mat;
}
// compatibilidad con las frutas existentes
const sss = (mat, color, fuerza = 0.3, ao = false, extra = {}) =>
  piel(mat, { carne: color, atravesar: fuerza * 0.45, bordes: fuerza * 0.7, interior: fuerza * 0.15, ao, ...extra });

/* ---------- pelillos: cintas finísimas siempre de cara a la cámara ---------- */
const PELUSA_UNIFORMS = LUZ_U;
function pelusa(raices, { color = "#f3dcd8", piel: pielCol = "#b0101a", opacidad = 0.32, halo = 1.2, rebote = 0.43, minPx = 0.9 } = {}) {
  const S = 3, pos = [], idx = [];
  for (let s = 0; s <= S; s++) { pos.push(-1, s / S, 0, 1, s / S, 0); if (s < S) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const n = raices.length;
  const R = new Float32Array(n * 3), D = new Float32Array(n * 3), P = new Float32Array(n * 4);
  raices.forEach((r, i) => { R.set(r.p, i * 3); D.set(r.d, i * 3); P.set([r.largo, r.ancho, r.rnd, r.curva], i * 4); });
  g.setAttribute("iRoot", new THREE.InstancedBufferAttribute(R, 3));
  g.setAttribute("iDir", new THREE.InstancedBufferAttribute(D, 3));
  g.setAttribute("iP", new THREE.InstancedBufferAttribute(P, 4));
  g.instanceCount = n;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true,
    uniforms: { ...PELUSA_UNIFORMS, uColor: { value: new THREE.Color(color) }, uPiel: { value: new THREE.Color(pielCol) },
      uK: { value: new THREE.Vector4(opacidad, halo, rebote, minPx) } },
    vertexShader: `
      #include <common>
      #include <clipping_planes_pars_vertex>
      attribute vec3 iRoot, iDir; attribute vec4 iP;
      uniform vec2 uRes; uniform vec4 uK;
      varying float vT, vA; varying vec3 vTan, vPos, vN;
      void main(){
        float t = position.y;
        vN = normalize((modelViewMatrix * vec4(iDir, 0.0)).xyz);
        vec3 lado = normalize(cross(iDir, normalize(vec3(iP.z - 0.5, 0.31, 0.77 - iP.z))));
        vec3 p = iRoot + (iDir * t + lado * (iP.w * t * t)) * iP.x;
        vec3 tg = normalize(iDir + lado * (2.0 * iP.w * t));
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        vec3 tV = normalize((modelViewMatrix * vec4(tg, 0.0)).xyz);
        vec3 s = normalize(cross(tV, normalize(-mvPosition.xyz)));
        float pxMundo = -mvPosition.z * 2.0 / (projectionMatrix[1][1] * uRes.y);
        float w = iP.y * (1.0 - 0.8 * t);
        float we = max(w, uK.w * pxMundo);
        vA = w / we;
        mvPosition.xyz += s * position.x * we * 0.5;
        vT = t; vTan = tV; vPos = mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <clipping_planes_pars_fragment>
      uniform vec3 uColor, uPiel, uKeyDir, uKeyCol, uRimDir, uRimCol; uniform vec4 uK;
      varying float vT, vA; varying vec3 vTan, vPos, vN;
      void main(){
        #include <clipping_planes_fragment>
        vec3 N = normalize(vN);
        vec3 T = normalize(vTan), V = normalize(-vPos);
        // sombreado de pelo: difuso según el ángulo con la fibra y brillo alargado
        float dk = sqrt(max(0.0, 1.0 - pow(dot(T, uKeyDir), 2.0)));
        vec3 H = normalize(uKeyDir + V);
        float sp = pow(sqrt(max(0.0, 1.0 - pow(dot(T, H), 2.0))), 80.0);
        float sil = pow(1.0 - abs(dot(N, V)), 3.0);
        float lk = pow(saturate(dot(N, uKeyDir) * 0.6 + 0.4), 2.0);
        float lr = saturate(dot(N, uRimDir) * 0.7 + 0.3);
        float halo = sil * (pow(saturate(dot(V, -uRimDir) * 0.5 + 0.5), 2.0) * lr);
        vec3 c = uColor * uKeyCol * lk * (0.28 + 0.6 * dk + sp * 0.6) * RECIPROCAL_PI;
        c += uColor * uRimCol * halo * uK.y * RECIPROCAL_PI;
        c += uPiel * uKeyCol * lk * uK.z * 0.3 * (1.0 - vT) * RECIPROCAL_PI;
        float a = uK.x * vA * (1.0 - vT * 0.55);
        gl_FragColor = vec4(c, a);
      }`
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.userData.pelusa = true; mesh.renderOrder = 2;
  return mesh;
}

// recorte por mitad: cada mitad oculta lo que sobresale del plano de corte
function recortar(mesh, half, lado) {
  const base = new THREE.Plane(new THREE.Vector3(lado, 0, 0), 0);
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  mesh.material = mats.map(m => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.clippingPlanes = [new THREE.Plane()]; c.side = THREE.DoubleSide;
    if (m.isShaderMaterial) for (const k in PELUSA_UNIFORMS) c.uniforms[k] = PELUSA_UNIFORMS[k];
    return c; })[0];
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


// reparte pelillos sobre la superficie de una malla (proporcional al área)
function pelusaSobre(mesh, cuantos, largo, opts) {
  const g = mesh.geometry, p = g.attributes.position, idx = g.index ? g.index.array : null;
  const tri = (i, k) => idx ? idx[i * 3 + k] : i * 3 + k;
  const nt = (idx ? idx.length : p.count) / 3, areas = new Float32Array(nt);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  let tot = 0;
  for (let i = 0; i < nt; i++) {
    a.fromBufferAttribute(p, tri(i, 0)); b.fromBufferAttribute(p, tri(i, 1)); c.fromBufferAttribute(p, tri(i, 2));
    tot += b.sub(a).cross(c.sub(a)).length() * 0.5; areas[i] = tot;
  }
  let sem = 11; const rnd = () => (sem = (sem * 16807) % 2147483647) / 2147483647;
  const raices = [];
  for (let s = 0; s < cuantos; s++) {
    const x = rnd() * tot; let lo = 0, hi = nt - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (areas[m] < x) lo = m + 1; else hi = m; }
    a.fromBufferAttribute(p, tri(lo, 0)); b.fromBufferAttribute(p, tri(lo, 1)); c.fromBufferAttribute(p, tri(lo, 2));
    let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const q = a.clone().addScaledVector(b.clone().sub(a), u).addScaledVector(c.clone().sub(a), v);
    n.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    if (n.dot(q) < 0) n.negate();
    const d = n.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.2)).normalize();
    raices.push({ p: [q.x, q.y, q.z], d: [d.x, d.y, d.z], largo: largo * (0.6 + rnd() * 0.8), ancho: 0.002, rnd: rnd(), curva: (rnd() - 0.5) * 0.6 });
  }
  return pelusa(raices, opts);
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
  [A, B].forEach((half, h) => {
    const pel = pelusaSobre(half.children[0], Math.round(26000 * CALIDAD.pelusa), 0.035, { color: "#ffeadc", piel: "#e0603a", opacidad: 0.2, halo: 1.6, rebote: 0.3 });
    recortar(pel, half, h ? -1 : 1); half.add(pel);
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
    return [0.64 * Math.pow(Math.sin(Math.min(1, u * 1.45) * Math.PI / 2), 0.85) * (1 - 0.06 * u - 0.12 * smooth(0.6, 1, u)), -0.95 + u * 1.6];
  }
  const u = (t - 0.8) / 0.2, rTop = 0.64 * 0.82;
  return [rTop * (1 - u), 0.65 - 0.42 * Math.sin(u * Math.PI / 2)];
}
// pelo largo dorado y rizado (estilo seco de la flor): tubo fino que se afina hacia la punta
function estilo(p0, nrm, rnd, largo) {
  const lado = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(nrm).normalize();
  const caida = new THREE.Vector3(0, -1, 0).addScaledVector(nrm, 0.3).normalize();
  const pts = [p0.clone(),
    p0.clone().addScaledVector(nrm, largo * 0.3).addScaledVector(lado, largo * 0.1),
    p0.clone().addScaledVector(nrm, largo * 0.5).addScaledVector(lado, largo * 0.35),
    p0.clone().addScaledVector(nrm, largo * 0.55).addScaledVector(lado, largo * 0.62).addScaledVector(caida, largo * 0.15),
    p0.clone().addScaledVector(nrm, largo * 0.42).addScaledVector(lado, largo * 0.78).addScaledVector(caida, largo * 0.32)];
  const curva = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curva, 16, 1, 5);
  const p = g.attributes.position, n = g.attributes.normal, col = [];
  const raiz = new THREE.Color("#e3cf86"), punta = new THREE.Color("#5c3a14"), c = new THREE.Color(), q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 6) / 16, r = 0.0055 * (1 - 0.65 * t);
    const centro = curva.getPointAt(Math.min(1, t));
    q.set(n.getX(i), n.getY(i), n.getZ(i)).multiplyScalar(r).add(centro);
    p.setXYZ(i, q.x, q.y, q.z);
    c.copy(raiz).lerp(punta, smooth(0.55, 1, t)); col.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}
function frambuesa() {
  const rdT = t => 0.2 * (0.55 + 0.45 * smooth(0, 0.35, t));
  const [A, B] = mitades({
    perfil: t => { const [r, y] = perfilFrambuesa(t); return [r > 0 ? r + rdT(t) * 0.9 * Math.min(1, r / 0.15) : 0, y + (t > 0.8 ? 0.06 : 0)]; },
    colorear: (x, y, z, c) => c.setRGB(0.12, 0.002, 0.008, THREE.LinearSRGBColorSpace),
    material: cobertura({ roughness: 0.5, clearcoat: 0 }),
    capas: [[1, "#9c1222", "rgba(255,90,110,.35)"], [0.8, "#f7efe6"], [0.66, "#e3c58f", "rgba(150,95,40,.35)"], [0.52, "#f7efe6"], [0.42, "#c41e3a", "rgba(255,190,190,.55)"]]
  });

  // drupas: bolitas translúcidas, un poco apretadas entre sí
  const drupa = new THREE.SphereGeometry(1, 36, 26);
  const matD = piel(new THREE.MeshPhysicalMaterial({
    color: "#ffffff", roughness: 0.4, ior: 1.355, specularIntensity: 5, sheen: 0.12, sheenRoughness: 0.55,
    sheenColor: new THREE.Color("#ffd9d9")
  }), { carne: "#d0401f", radio: 1, profundidad: [0.3, 0.035, 0.02], atravesar: 0.45, bordes: 0.2, interior: 0.6, esfera: true, ao: true, oscurecerBordes: 0.65, rebote: 0.045, relieve: MOVIL ? 0.35 : 0.8, frecRelieve: 30 });
  const datos = [[], []];
  const d = new THREE.Object3D(), col = new THREE.Color(), filas = 9;
  const oscuro = new THREE.Color().setRGB(0.2, 0.001, 0.012, THREE.LinearSRGBColorSpace);
  const maduro = new THREE.Color().setRGB(0.36, 0.0025, 0.012, THREE.LinearSRGBColorSpace);
  const vivo = new THREE.Color().setRGB(0.47, 0.006, 0.017, THREE.LinearSRGBColorSpace);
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
      const pos = new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r).addScaledVector(nrm, rd * 0.62);
      const k = rd * (0.95 + rnd() * 0.2);
      d.position.copy(pos); d.lookAt(pos.clone().add(nrm)); d.scale.set(k * 1.04, k * 1.0, k * 1.0); d.updateMatrix();
      const v = rnd();
      col.copy(oscuro).lerp(maduro, smooth(0, 0.5, v)).lerp(vivo, smooth(0.5, 1, v));
      datos[pos.x >= 0 ? 0 : 1].push({ m: d.matrix.clone(), c: col.clone(), pos, nrm, k });
    }
  }
  const q = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
  [A, B].forEach((half, h) => {
    const im = new THREE.InstancedMesh(drupa, matD, datos[h].length);
    datos[h].forEach((o, i) => { im.setMatrixAt(i, o.m); im.setColorAt(i, o.c); });
    im.receiveShadow = true;
    recortar(im, half, h ? -1 : 1);
    half.add(im);

    // pelusa de terciopelo: pelillos cortos repartidos por cada bolita
    const raices = [], porDrupa = Math.round(650 * CALIDAD.pelusa);
    datos[h].forEach(o => {
      for (let s = 0; s < porDrupa; s++) {
        // dirección al azar en la mitad exterior de la bolita
        q.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1); if (q.lengthSq() > 1) { s--; continue; }
        q.normalize(); if (q.z < -0.25) q.z = -q.z * 0.5;
        u.copy(q).applyMatrix4(o.m);              // punto sobre la superficie
        w.copy(u).sub(o.pos).normalize();          // normal aproximada
        const dir = w.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.1)).normalize();
        raices.push({ p: [u.x, u.y, u.z], d: [dir.x, dir.y, dir.z], largo: o.k * (0.12 + rnd() * 0.16), ancho: 0.002, rnd: rnd(), curva: (rnd() - 0.5) * 0.8 });
      }
    });
    const pel = pelusa(raices, { color: "#f3dcd8", piel: "#c0101a", opacidad: 0.32, halo: 0.8, rebote: 0.43 });
    recortar(pel, half, h ? -1 : 1);
    half.add(pel);

    // pelos largos dorados y rizados
    const geos = [];
    datos[h].forEach(o => {
      if (rnd() > 0.6) return;
      const p0 = o.pos.clone().addScaledVector(o.nrm, o.k * 0.82);
      geos.push(estilo(p0, o.nrm, rnd, 0.2 + rnd() * 0.14));
    });
    if (geos.length) {
      const sg = mergeGeometries(geos);
      const est = new THREE.Mesh(sg, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, sheen: 0.6, sheenColor: new THREE.Color("#fff0c0"), emissive: "#2a1a04" }));
      est.castShadow = false;
      recortar(est, half, h ? -1 : 1);
      half.add(est);
    }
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
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.035 }, uVig: { value: 0.12 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float v = smoothstep(0.95, 0.3, length((vUv - 0.5) * vec2(1.1, 1.0)));
      c.rgb *= mix(1.0 - uVig, 1.0, v);
      c.rgb += (h(vUv * 1000.0 + uTime) - 0.5) * uGrain;
      gl_FragColor = c;
    }`
};

// Iluminación de estudio: tres "cajas de luz" (principal, relleno y contraluz).
// Ángulos en grados respecto a la cámara: azimut (izq. negativo) y elevación.
// luz = intensidad del panel real; eq = intensidad equivalente para translucidez y pelillos
const LUCES = {
  key: { az: -48, el: 46, tam: 58, tira: 0.25, color: "#fff3e6", luz: 2.2, eq: 3.6, panel: 2.2 },
  fill: { az: 95, el: -8, tam: 30, tira: 1, color: "#ffe2d6", luz: 0.5, eq: 0.5, panel: 0.3 },
  rim: { az: 142, el: 22, tam: 12, tira: 1, color: "#fff4ea", luz: 35, eq: 6, panel: 10 }
};
const D_LUZ = 6;
const tamPanel = l => { const b = 2 * D_LUZ * Math.tan(THREE.MathUtils.degToRad(l.tam / 2)); return [b / Math.sqrt(l.tira), b * Math.sqrt(l.tira)]; };
const dirLuz = (az, el, r = 1) => {
  const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(r);
};
function texturaCaja() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), grad = g.createRadialGradient(64, 64, 10, 64, 64, 64);
  grad.addColorStop(0, "#fff"); grad.addColorStop(0.55, "#fff"); grad.addColorStop(1, "#000");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
function entornoEstudio(renderer) {
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0x000000);
  const tex = texturaCaja(), R = 10;
  for (const l of Object.values(LUCES)) {
    const base = 2 * R * Math.tan(THREE.MathUtils.degToRad(l.tam / 2));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(base / Math.sqrt(l.tira), base * Math.sqrt(l.tira)),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(l.color).multiplyScalar(l.panel), alphaMap: tex, transparent: true, side: THREE.DoubleSide }));
    m.position.copy(dirLuz(l.az, l.el, R)); m.lookAt(0, 0, 0);
    sc.add(m);
  }
  // techo: una caja de luz enorme y tenue que rellena la parte de arriba
  const techo = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff0e8").multiplyScalar(0.5), alphaMap: tex, transparent: true, side: THREE.DoubleSide }));
  techo.position.set(0, R, 0); techo.lookAt(0, 0, 0); sc.add(techo);
  // un suelo muy tenue que da un poco de rebote cálido desde abajo
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(8, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color("#2a1410").multiplyScalar(0.25) }));
  suelo.rotation.x = -Math.PI / 2; suelo.position.y = -4; sc.add(suelo);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(sc, 0.02).texture;
  pmrem.dispose();
  return env;
}

export function crearEscena(canvas, { tipo = "frambuesa", interactivo = false, ancho, alto, preserve = false, alCambiar, calidad } = {}) {
  const movil = calidad ? calidad === "baja" : MOVIL;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: preserve, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, movil ? 1.25 : 1.5));
  renderer.setClearColor(0x000000, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.environment = entornoEstudio(renderer);
  scene.environmentIntensity = 1.0;

  // luces que acompañan a la cámara (la fruta "gira" bajo un estudio fijo)
  const rig = new THREE.Group(); scene.add(rig);
  RectAreaLightUniformsLib.init();
  const luces = {};
  for (const [k, l] of Object.entries(LUCES)) {
    const [w, h] = tamPanel(l);
    const d = k === "fill" ? new THREE.DirectionalLight(l.color, l.luz) : new THREE.RectAreaLight(l.color, l.luz, w, h);
    d.position.copy(dirLuz(l.az, l.el, D_LUZ)); d.lookAt(0, 0, 0); rig.add(d);
    d.userData.eq = l.eq;
    luces[k] = d;
  }

  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 100);
  const DIST = 9.4, ALTURA = 0.2;
  camera.position.set(0, Math.sin(ALTURA) * DIST, Math.cos(ALTURA) * DIST);

  // postprocesado: suavizado de bordes real (MSAA), oclusión, desenfoque, resplandor y grano
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: movil ? 2 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  let gtao = null, bokeh = null;
  const sinPelusa = pass => {
    const r = pass.render.bind(pass);
    pass.render = (...a) => {
      const ocultos = [];
      scene.traverse(o => { if (o.userData.pelusa && o.visible) { o.visible = false; ocultos.push(o); } });
      r(...a); ocultos.forEach(o => (o.visible = true));
    };
  };
  if (!movil) {
    gtao = new GTAOPass(scene, camera, 512, 512);
    gtao.blendIntensity = 0.9;
    gtao.updateGtaoMaterial({ radius: 0.12, distanceExponent: 1.2, thickness: 0.6, scale: 1.4, samples: 16 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    sinPelusa(gtao);
    composer.addPass(gtao);
    bokeh = new BokehPass(scene, camera, { focus: DIST - 0.75, aperture: 0.0045, maxblur: 0.006 });
    sinPelusa(bokeh);
    composer.addPass(bokeh);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.32, 0.75, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grain = new ShaderPass(GrainShader);
  composer.addPass(grain);

  let pastel, controls = null, apertura = 0, objetivo = 0;
  const target = new THREE.Vector3(0, 0, 0);

  function poner(t) {
    if (pastel) {
      scene.remove(pastel);
      pastel.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
    REGISTRO.length = 0;
    pastel = PASTELES[t].crear();
    pastel.traverse(o => {
      
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      ms.forEach(m => { if (m.isMeshStandardMaterial) m.envMapIntensity = 1.78; });
    });
    const box = new THREE.Box3().setFromObject(pastel), c = box.getCenter(new THREE.Vector3());
    pastel.position.sub(c);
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
    controls.addEventListener("start", () => { ultimaInteraccion = performance.now(); });
    controls.addEventListener("end", () => { ultimaInteraccion = performance.now(); });
    let ini = null;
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
    const pr = renderer.getPixelRatio();
    LUZ_U.uRes.value.set(w * pr, h * pr);
  }
  ajustar();

  // el estudio de luces sigue a la cámara alrededor de la fruta
  const sph = new THREE.Spherical(), tmp = new THREE.Vector3();
  const ajustes = { inclinar: 0 };
  function actualizarLuces() {
    sph.setFromVector3(tmp.copy(camera.position).sub(target));
    const alto = -(Math.PI / 2 - ALTURA - sph.phi) * ajustes.inclinar;
    rig.rotation.set(alto, sph.theta, 0, "YXZ");
    scene.environmentRotation.set(alto, sph.theta, 0, "YXZ");
    rig.updateMatrixWorld(true); camera.updateMatrixWorld();
    const dirV = (l, out) => out.copy(l.position).transformDirection(rig.matrixWorld).transformDirection(camera.matrixWorldInverse);
    for (const [k, l] of Object.entries(luces)) {
      const n = k[0].toUpperCase() + k.slice(1);
      dirV(l, LUZ_U["u" + n + "Dir"].value).normalize();
      LUZ_U["u" + n + "Col"].value.copy(l.color).multiplyScalar(l.userData.eq);
    }
    // enfoque: justo por delante del centro de la fruta
    if (bokeh) bokeh.uniforms.focus.value = camera.position.distanceTo(target) - 0.75;
  }

  const render = (time = 0) => { actualizarLuces(); grain.uniforms.uTime.value = time % 100; composer.render(); };

  // plano "de cine": órbita lenta, ligera subida y bajada, acercamiento y un leve pulso de cámara en mano
  const reel = time => {
    const t = time / 1000;
    return { phi: Math.PI / 2 - ALTURA - 0.12 * Math.sin(t * 0.23), radius: DIST * (1 - 0.08 * Math.sin(t * 0.17)) };
  };
  const mano = (t, a) => a * (Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3 + 1.3) * 0.3 + Math.sin(t * 5.1 + 0.4) * 0.1);

  let ultimo = performance.now();
  if (interactivo) {
    window.addEventListener("resize", ajustar);
    const s = new THREE.Spherical();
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
        s.theta += dt * 0.2;
        s.phi += (r.phi - s.phi) * Math.min(1, dt * 1.5);
        s.radius += (r.radius - s.radius) * Math.min(1, dt * 1.5);
        camera.position.setFromSpherical(s).add(controls.target);
      }
      controls.update();
      // cámara en mano: un temblor mínimo que no se acumula
      const t = now / 1000, off = new THREE.Vector3(mano(t, 0.012), mano(t + 7, 0.01), 0).applyQuaternion(camera.quaternion);
      camera.position.add(off);
      render(now);
      camera.position.sub(off);
    });
  }

  // para renders estáticos
  const fijarApertura = (t, angulo = 0.5) => {
    apertura = objetivo = t; pastel.userData.abrir(t);
    const sp = new THREE.Spherical(DIST * (1 + 0.3 * t), Math.PI / 2 - ALTURA, t ? 0 : angulo);
    camera.position.setFromSpherical(sp); camera.lookAt(target);
  };
  return { poner, render, abrir, fijarApertura, renderer, camera, scene, luces, composer, bokeh, gtao, bloom, grain, registro: REGISTRO, luz: LUZ_U, LUCES, ajustes };
}
