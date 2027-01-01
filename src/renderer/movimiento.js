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

const quieto = () => apagado() || sistemaQuieto.matches;

// Redibuja una lista y lleva cada fila desde donde estaba hasta su lugar nuevo.
// Solo mide si cambió el orden, y si cambió casi todo (un filtro) no mueve nada.
export function reordenar(lista, atributo, ids, pintar, maximo = 3) {
  const filas = () => [...lista.querySelectorAll(`[${atributo}]`)].map((fila) => [fila.getAttribute(atributo), fila]);
  const antes = filas();
  const viejos = new Set(antes.map(([id]) => id));
  const nuevos = new Set(ids);
  const distintos = ids.filter((id) => !viejos.has(id)).length + antes.filter(([id]) => !nuevos.has(id)).length;
  if (quieto() || lista.hidden || !antes.length || distintos > maximo || antes.map(([id]) => id).join() === ids.join()) { pintar(); return; }
  const lugares = new Map(antes.map(([id, fila]) => [id, fila.getBoundingClientRect().top]));
  pintar();
  for (const [id, fila] of filas()) {
    if (!lugares.has(id)) continue;
    const { top } = fila.getBoundingClientRect();
    const corrido = lugares.get(id) - top;
    if (Math.abs(corrido) < 1 || Math.min(top, lugares.get(id)) > innerHeight) continue;
    fila.animate([{ transform: `translateY(${Math.max(-320, Math.min(320, corrido))}px)` }, {}], { duration: 240, easing: CURVA });
  }
}

// La marca de lo elegido viaja de la opción anterior a la nueva.
function correrMarca(caja, desde, elegido) {
  if (quieto() || !elegido || !desde?.width) return;
  const hasta = elegido.getBoundingClientRect();
  const marco = caja.getBoundingClientRect();
  if (!hasta.width) return;
  const estilo = getComputedStyle(elegido);
  const marca = document.createElement(caja.tagName === 'UL' ? 'li' : 'span');
  marca.className = 'marca-viajera';
  marca.setAttribute('aria-hidden', 'true');
  Object.assign(marca.style, {
    left: `${hasta.left - marco.left - caja.clientLeft + caja.scrollLeft}px`, top: `${hasta.top - marco.top - caja.clientTop + caja.scrollTop}px`,
    width: `${hasta.width}px`, height: `${hasta.height}px`, background: estilo.backgroundColor, borderRadius: estilo.borderRadius,
  });
  caja.append(marca);
  const opciones = { duration: 220, easing: CURVA };
  elegido.animate([{ backgroundColor: 'transparent' }, { backgroundColor: 'transparent' }], opciones);
  marca.animate([{ transform: `translate(${desde.left - hasta.left}px, ${desde.top - hasta.top}px) scale(${desde.width / hasta.width}, ${desde.height / hasta.height})` }, { transform: 'none' }], opciones)
    .finished.catch(() => {}).finally(() => marca.remove());
}

export function conMarca(caja, selector, pintar) {
  const desde = caja?.querySelector(selector)?.getBoundingClientRect();
  pintar();
  if (caja) correrMarca(caja, desde, caja.querySelector(selector));
}

// Un panel que se redibuja entero: los interruptores y selectores que cambiaron hacen su recorrido.
export function conControles(panel, pintar) {
  const leer = () => ({
    botones: [...panel.querySelectorAll('.cfg-switch')],
    grupos: [...panel.querySelectorAll('.cfg-seg')],
  });
  const antes = leer();
  const prendidos = antes.botones.map((uno) => uno.classList.contains('on'));
  const elegidos = antes.grupos.map((uno) => uno.querySelector('.sel')?.getBoundingClientRect());
  const cuales = antes.grupos.map((uno) => [...uno.children].findIndex((opcion) => opcion.classList.contains('sel')));
  pintar();
  if (quieto()) return;
  const ahora = leer();
  if (ahora.botones.length === prendidos.length) ahora.botones.forEach((uno, i) => {
    const on = uno.classList.contains('on');
    if (on === prendidos[i]) return;
    const [de, a] = on ? [0, 16] : [16, 0];
    uno.querySelector('.cfg-knob').animate([{ transform: `translateX(${de}px)` }, { transform: 'translateX(8px) scaleX(1.25)', offset: 0.4 }, { transform: `translateX(${a}px)` }], { duration: 220, easing: CURVA });
  });
  if (ahora.grupos.length === cuales.length) ahora.grupos.forEach((uno, i) => {
    const elegido = uno.querySelector('.sel');
    if (elegido && cuales[i] >= 0 && [...uno.children].indexOf(elegido) !== cuales[i]) correrMarca(uno, elegidos[i], elegido);
  });
}

// Las barras de uso se llenan desde cero. `inicio`: igual que en entrar().
export function llenar(contenedor, inicio = performance.now()) {
  const paso = performance.now() - inicio;
  if (quieto() || paso > 700) return;
  contenedor.querySelectorAll('.uso-barra span').forEach((barra, i) => {
    const animacion = barra.animate([{ transform: 'scaleX(0)' }, {}], { duration: 600, delay: i * 60, easing: CURVA, fill: 'backwards' });
    animacion.currentTime = paso;
  });
}

// Cambiar de tema: el nuevo se abre en círculo desde donde se hizo clic.
let clic = null;
addEventListener('pointerdown', ({ clientX, clientY }) => { clic = { x: clientX, y: clientY, hora: performance.now() }; }, true);
export function cambiarTema(aplicar) {
  if (quieto() || document.hidden || !document.startViewTransition) { aplicar(); return; }
  const { x, y } = clic && performance.now() - clic.hora < 1500 ? clic : { x: innerWidth / 2, y: 0 };
  const radio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const cambio = document.startViewTransition(aplicar);
  cambio.finished.catch(() => {});
  cambio.ready.then(() => document.documentElement.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radio}px at ${x}px ${y}px)`] },
    { duration: 420, easing: 'cubic-bezier(0.77, 0, 0.175, 1)', pseudoElement: '::view-transition-new(root)' },
  )).catch(() => {});
}

// Hojitas de yerba que saltan desde un elemento. Para algo que pasa una vez.
export function festejar(origen) {
  if (quieto() || !origen) return;
  const { left, top, width, height } = origen.getBoundingClientRect();
  const lugar = origen.closest('dialog') ?? document.body;
  for (let i = 0; i < 26; i += 1) {
    const hoja = document.createElement('i');
    hoja.className = 'hoja-yerba';
    hoja.setAttribute('aria-hidden', 'true');
    Object.assign(hoja.style, { left: `${left + width / 2}px`, top: `${top + height / 2}px`, background: ['#7fa650', '#5d8a3a', '#a9c46c', '#d97757'][i % 4] });
    lugar.append(hoja);
    const rumbo = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
    const fuerza = 70 + Math.random() * 130;
    const [x, y, giro] = [Math.cos(rumbo) * fuerza, Math.sin(rumbo) * fuerza, Math.random() * 720 - 360];
    hoja.animate([
      { transform: 'translate(0, 0) scale(0.6)', easing: CURVA },
      { transform: `translate(${x}px, ${y}px) rotate(${giro / 2}deg)`, opacity: 1, offset: 0.4, easing: 'ease-in-out' },
      { transform: `translate(${x * 1.3}px, ${y + 190}px) rotate(${giro}deg)`, opacity: 0 },
    ], { duration: 1100 + Math.random() * 500, fill: 'forwards' }).finished.catch(() => {}).finally(() => hoja.remove());
  }
}

// Abrir una sección de la barra lateral con el mouse: sus filas bajan una atrás de la otra.
document.addEventListener('click', (evento) => {
  const seccion = evento.detail > 0 && evento.target.closest?.('.side-section[aria-controls]');
  const lista = seccion && document.getElementById(seccion.getAttribute('aria-controls'));
  if (lista && !lista.hidden) enFila(lista.children, { y: -5, cada: 20, tope: 8, duracion: 180 });
});
