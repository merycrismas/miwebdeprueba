/* =========================================================
   CONFIGURACIÓN — cambia estos datos por los tuyos
   ========================================================= */
const CONFIG = {
  whatsapp: "34600000000",          // Número con prefijo de país, sin + ni espacios
  email: "hola@ateliersucre.es",
  antelacionDias: 3                 // Días mínimos de antelación para un pedido
};

/* ---------- Año del footer ---------- */
document.getElementById("year").textContent = new Date().getFullYear();

/* ---------- Nav: sombra al hacer scroll ---------- */
const nav = document.getElementById("nav");
const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 20);
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

/* ---------- Menú móvil ---------- */
const toggle = document.getElementById("navToggle");
const links = document.getElementById("navLinks");
toggle.addEventListener("click", () => {
  const open = links.classList.toggle("is-open");
  toggle.setAttribute("aria-expanded", open);
});
links.querySelectorAll("a").forEach(a =>
  a.addEventListener("click", () => {
    links.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
  })
);

/* ---------- Imágenes que aún no existen: muestra el placeholder ---------- */
document.querySelectorAll(".ph img").forEach(img => {
  const hide = () => img.classList.add("is-missing");
  if (img.complete && img.naturalWidth === 0) hide();
  img.addEventListener("error", hide);
});

/* ---------- Animación de aparición ---------- */
const io = new IntersectionObserver(entries => {
  entries.forEach(e => {
    if (e.isIntersecting) {
      e.target.classList.add("is-visible");
      io.unobserve(e.target);
    }
  });
}, { threshold: 0.12 });
document.querySelectorAll(".reveal").forEach(el => io.observe(el));

/* ---------- Fecha mínima del pedido ---------- */
const fecha = document.getElementById("fecha");
const min = new Date();
min.setDate(min.getDate() + CONFIG.antelacionDias);
fecha.min = min.toISOString().split("T")[0];

/* ---------- Formulario de pedido ---------- */
const form = document.getElementById("orderForm");
const errorBox = document.getElementById("formError");

function validar() {
  let ok = true;
  form.querySelectorAll("[required]").forEach(field => {
    const valido = field.type === "checkbox" ? field.checked : field.checkValidity();
    field.classList.toggle("invalid", !valido);
    if (!valido) ok = false;
  });
  if (!ok) {
    errorBox.textContent = fecha.validity.rangeUnderflow
      ? `La fecha debe ser con al menos ${CONFIG.antelacionDias} días de antelación.`
      : "Revisa los campos marcados con *.";
  } else {
    errorBox.textContent = "";
  }
  return ok;
}

function construirMensaje() {
  const d = Object.fromEntries(new FormData(form));
  const fechaBonita = d.fecha
    ? new Date(d.fecha + "T12:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })
    : "";
  return [
    "Hola, quiero hacer un pedido:",
    "",
    `• Nombre: ${d.nombre}`,
    `• Teléfono: ${d.telefono}`,
    d.email ? `• Email: ${d.email}` : null,
    `• Producto: ${d.producto}`,
    `• Raciones/piezas: ${d.raciones}`,
    `• Fecha: ${fechaBonita}`,
    `• Entrega: ${d.entrega}`,
    d.alergias ? `• Alergias: ${d.alergias}` : null,
    d.mensaje ? `• Idea: ${d.mensaje}` : null
  ].filter(Boolean).join("\n");
}

form.addEventListener("submit", e => {
  e.preventDefault();
  if (!validar()) return;
  const url = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(construirMensaje())}`;
  window.open(url, "_blank", "noopener");
});

document.getElementById("mailBtn").addEventListener("click", () => {
  if (!validar()) return;
  const asunto = encodeURIComponent("Nuevo pedido desde la web");
  window.location.href = `mailto:${CONFIG.email}?subject=${asunto}&body=${encodeURIComponent(construirMensaje())}`;
});

// Quita el rojo en cuanto el usuario corrige un campo
form.addEventListener("input", e => e.target.classList.remove("invalid"));
