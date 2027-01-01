// Lo que se mueve mientras Claude trabaja: los iconos de actividad.
// No importa nada: así se puede mostrar también fuera de la aplicación.
const NS = 'http://www.w3.org/2000/svg';
const sistemaQuieto = matchMedia('(prefers-reduced-motion: reduce)');
const quieto = () => sistemaQuieto.matches || document.body.classList.contains('movimiento-reducido');
const poner = (elemento, atributos) => { for (const [nombre, valor] of Object.entries(atributos)) elemento.setAttribute(nombre, valor); return elemento; };

// ---------- Iconos de actividad ----------

export const ACTIVIDADES = {
  trabajar: 'Claude está ejecutando un comando o trabajando',
  pensar: 'Claude está pensando, leyendo o buscando',
  crear: 'Claude está creando un archivo',
  esperar: 'Claude está cargando herramientas o esperando',
};

// Los dibujos son los de «Mis spinners animados»: posiciones en una caja de 24 y tiempo en pulsos.
const PULSO = (19 / 30) * 1000;
const acelerar = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const suave = (p) => { const x = Math.max(0, Math.min(1, p)); return x * x * (3 - 2 * x); };

// Cuatro puntos: las dos diagonales se turnan para dar media vuelta.
function trabajar(k, t) {
  const turno = Math.floor(t) % 2;
  const avance = acelerar(t % 1);
  const gira = k % 2 !== turno;
  const angulo = (([225, 315, 45, 135][k] + (gira ? (turno ? -180 : 180) * avance : 0)) * Math.PI) / 180;
  const radio = gira ? 5.57 * (1 - 0.4 * Math.sin(Math.PI * avance)) : 5.57;
  return [radio * Math.cos(angulo), radio * Math.sin(angulo), 1.55];
}
// Tres puntos: un anillo que gira de canto y cada tanto se inclina. Adelante se ve más grande.
function pensar(k, t) {
  const inclinado = suave((t - 1) / 0.4) * (1 - suave((t - 2) / 0.4));
  const angulo = Math.PI + ((t + k) * Math.PI * 2) / 3;
  const z = Math.sin(angulo);
  return [5.6 * Math.cos(angulo), z * (z > 0 ? 4 : 2.2) * inclinado, 1.4 + 0.5 * z];
}
// La ola: cuando crece el del medio se achican los de los costados, y al revés. Acá `t` son cuadros.
function esperar(k, t) {
  const abierta = t < 10 ? suave((t + 4) / 9) : t < 26 ? 1 - suave((t - 15) / 8) : suave((t - 37) / 9);
  return k === 1 ? [0, 0, 1.8 - 0.75 * abierta] : [(k - 1) * (4 + 1.4 * abierta), 0, 1.1 + 0.6 * abierta];
}

// Cuántos puntos, su recorrido, cuánto dura en su unidad y en milisegundos.
const PUNTOS = { trabajar: [4, trabajar, 2, 2 * PULSO], pensar: [3, pensar, 3, 3 * PULSO], esperar: [3, esperar, 41, (41 / 30) * 1000] };
const CUADRO = 1000 / 30; // a 30 cuadros por segundo, como los originales: cuesta la mitad que a 60
const TAMANO = 1.25; // de la caja de 24 a píxeles
const RADIO = 1.4; // el del punto sin agrandar
const lugarDe = (camino, k, t) => { const [x, y, radio] = camino(k, t); return `transform: translate(${(x * TAMANO).toFixed(2)}px, ${(y * TAMANO).toFixed(2)}px) scale(${(radio / RADIO).toFixed(3)})`; };
// Son animaciones de CSS y no de `animate()`: esas siguen corriendo, y gastando, aunque el elemento ya no esté.
const hoja = new CSSStyleSheet();
const escritas = new Set();
// `estilo` dice cómo se ve en cada momento de la vuelta, de 0 a 1.
function repetir(elemento, nombre, duration, estilo) {
  if (quieto()) return;
  if (!escritas.has(nombre)) {
    if (!escritas.size) document.adoptedStyleSheets = [...document.adoptedStyleSheets, hoja];
    escritas.add(nombre);
    const pasos = Math.round(duration / CUADRO);
    hoja.insertRule(`@keyframes ${nombre} { ${Array.from({ length: pasos + 1 }, (_, i) => `${((i / pasos) * 100).toFixed(4)}% { ${estilo((i % pasos) / pasos)} }`).join(' ')} }`);
  }
  // Todas llevan la hora de la página: si la conversación se redibuja, el movimiento sigue donde iba.
  elemento.style.animation = `${nombre} ${duration}ms step-end ${-(performance.now() % duration).toFixed(1)}ms infinite`;
}
// Los que se mueven a la vez cambian en el mismo cuadro: repartidos, la ventana se dibujaría el doble de veces.
const JUNTAS = /^(actividad-|parpadeo$|respirar$)/;
const juntar = (animacion) => { if (JUNTAS.test(animacion.animationName) && animacion.playState === 'running') animacion.startTime = -animacion.effect.getTiming().delay; };
document.addEventListener('animationstart', ({ target, animationName }) => { if (JUNTAS.test(animationName)) target.getAnimations().forEach(juntar); });
export const juntarTodas = () => document.getAnimations().forEach(juntar);

function pluma() {
  const svg = poner(document.createElementNS(NS, 'svg'), { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const grupo = svg.appendChild(document.createElementNS(NS, 'g'));
  const trazo = grupo.appendChild(poner(document.createElementNS(NS, 'path'), { pathLength: 1, 'stroke-dasharray': 1, d: 'M4 21 L9 15 C7 9 12 3 17 3.5 C21 4 20 9 18 11 C20 11 19 15 14 16 L9 15 L16 8' }));
  repetir(trazo, 'actividad-trazo', 3000, (p) => `stroke-dashoffset: ${(1 - suave(p / 0.18)).toFixed(3)}`);
  repetir(grupo, 'actividad-vaiven', 3000, (p) => `transform: rotate(${(6 * suave(p < 0.5 ? p * 2 : 2 - p * 2) - 3).toFixed(2)}deg)`);
  return svg;
}

export function actividad(tipo = 'pensar', traducir = (texto) => texto) {
  const caja = document.createElement('span');
  caja.className = 'actividad';
  caja.dataset.tipo = tipo;
  caja.title = traducir(ACTIVIDADES[tipo]);
  if (tipo === 'crear') { caja.append(pluma()); return caja; }
  const [cuantos, camino, largo, duration] = PUNTOS[tipo];
  for (let k = 0; k < cuantos; k++) {
    const punto = caja.appendChild(document.createElement('i'));
    const estilo = (p) => lugarDe(camino, k, p * largo);
    punto.style.transform = estilo(0).slice('transform: '.length);
    repetir(punto, `actividad-${tipo}-${k}`, duration, estilo);
  }
  return caja;
}
