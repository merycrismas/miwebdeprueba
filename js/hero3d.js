// Visor 3D interactivo de la portada
import { crearEscena, PASTELES } from "./pasteles3d.js";

const canvas = document.getElementById("stageCanvas");
const poster = document.getElementById("stagePoster");
const nombre = document.getElementById("stageName");

try {
  const escena = crearEscena(canvas, { tipo: "manzana", interactivo: true });
  requestAnimationFrame(() => document.getElementById("stage").classList.add("is-3d"));

  document.querySelectorAll("#chips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#chips .chip").forEach(c => c.classList.remove("is-active"));
      chip.classList.add("is-active");
      const t = chip.dataset.tipo;
      escena.poner(t);
      nombre.textContent = PASTELES[t].nombre;
      poster.src = `img/renders/${t.toLowerCase()}.webp`;
    });
  });
} catch (e) {
  // Sin WebGL: se queda la imagen fija
  console.warn("3D no disponible:", e);
}
