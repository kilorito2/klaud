// Entradas suaves de lo que aparece en pantalla. Solo opacidad y desplazamiento, así no frena a la app.
// El resto del movimiento (menús, diálogos, botones) está al final de styles.css.
const CURVA = 'cubic-bezier(0.23, 1, 0.32, 1)';
const sistemaQuieto = matchMedia('(prefers-reduced-motion: reduce)');
const apagado = () => document.body.classList.contains('movimiento-reducido');

// `inicio` sirve para lo que se vuelve a dibujar a mitad de camino: sigue donde iba en vez de empezar otra vez.
export function entrar(elemento, { y = 8, demora = 0, duracion = 220, inicio } = {}) {
  if (!elemento || apagado()) return;
  const paso = inicio === undefined ? 0 : performance.now() - inicio;
  if (paso >= duracion + demora) return;
  const desde = sistemaQuieto.matches || !y ? { opacity: 0 } : { opacity: 0, transform: `translateY(${y}px)` };
  const animacion = elemento.animate([desde, {}], { duration: duracion, delay: demora, easing: CURVA, fill: 'backwards' });
  if (paso) animacion.currentTime = paso;
}

// Uno atrás del otro, para listas cortas que se ven de vez en cuando.
export function enFila(elementos, { cada = 35, tope = 10, ...opciones } = {}) {
  [...elementos].forEach((elemento, i) => entrar(elemento, { ...opciones, demora: Math.min(i, tope) * cada }));
}

// Recuerda qué había en una lista que se redibuja entera y anima solo lo que se sumó.
export function alSumarse(maximo = 3) {
  let conocidos = null;
  const inicios = new Map();
  return (pares, opciones) => {
    const nuevos = conocidos ? pares.filter(([id]) => !conocidos.has(id)) : [];
    // Muchos de golpe no son novedades: cambió la lista entera.
    if (nuevos.length <= maximo) for (const [id] of nuevos) inicios.set(id, performance.now());
    conocidos = new Set(pares.map(([id]) => id));
    for (const [id, elemento] of pares) if (inicios.has(id)) entrar(elemento, { ...opciones, inicio: inicios.get(id) });
    for (const [id, inicio] of inicios) if (performance.now() - inicio > 1000) inicios.delete(id);
  };
}

// Un cambio de icono que confirma algo, como «copiado».
export function confirmar(elemento) {
  if (!elemento || apagado() || sistemaQuieto.matches) return;
  elemento.animate([{ opacity: 0, transform: 'scale(0.8)' }, {}], { duration: 160, easing: CURVA });
}

// Cuánto esperar antes de sacar de la página algo que se está yendo.
export const salida = () => (apagado() ? 0 : 200);
