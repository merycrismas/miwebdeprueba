// Visor 3D interactivo de la portada: girar y abrir para ver el interior
import { crearEscena, PASTELES } from "./pasteles3d.js?v=20261216d";

const stage = document.getElementById("stage");
const canvas = document.getElementById("stageCanvas");
const poster = document.getElementById("stagePoster");
const nombre = document.getElementById("stageName");
const hint = document.getElementById("stageHint");
const sabor = document.getElementById("stageSabor");
const boton = document.getElementById("stageOpen");
let tipo = "frambuesa";

function alCambiar(abierto) {
  stage.classList.toggle("is-open", abierto);
  boton.textContent = abierto ? "Cerrar" : "Ver por dentro";
  boton.setAttribute("aria-pressed", abierto);
  hint.textContent = abierto ? "Toca para cerrarlo" : "Arrastra para girar · toca para abrirlo";
  sabor.textContent = PASTELES[tipo].sabor;
}

try {
  const escena = crearEscena(canvas, { tipo, interactivo: true, alCambiar });
  requestAnimationFrame(() => stage.classList.add("is-3d"));
  boton.addEventListener("click", () => escena.abrir());

  document.querySelectorAll("#chips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("#chips .chip").forEach(c => c.classList.remove("is-active"));
      chip.classList.add("is-active");
      tipo = chip.dataset.tipo;
      escena.poner(tipo);
      alCambiar(false);
      nombre.textContent = PASTELES[tipo].nombre;
      poster.src = `img/renders/${tipo}.webp`;
    });
  });
} catch (e) {
  // Sin WebGL: se queda la imagen fija y el botón no hace falta
  boton.hidden = true;
  hint.textContent = "";
  console.warn("3D no disponible:", e);
}
