// Lo que se mueve mientras Claude trabaja: los iconos de actividad y el Claude chiquito de Code.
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
const PASOS = 90;
const TAMANO = 1.25; // de la caja de 24 a píxeles
const RADIO = 1.4; // el del punto sin agrandar
const cuadros = (camino, k, largo) => Array.from({ length: PASOS + 1 }, (_, i) => {
  const [x, y, radio] = camino(k, Math.min((i / PASOS) * largo, largo - 1e-6));
  return { transform: `translate(${(x * TAMANO).toFixed(2)}px, ${(y * TAMANO).toFixed(2)}px) scale(${(radio / RADIO).toFixed(3)})` };
});
// Todos llevan la hora de la página: si la conversación se redibuja, el movimiento sigue donde iba.
const repetir = (elemento, pasos, opciones) => { if (!quieto()) elemento.animate(pasos, { iterations: Infinity, ...opciones }).startTime = 0; };

function pluma() {
  const svg = poner(document.createElementNS(NS, 'svg'), { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  const grupo = svg.appendChild(document.createElementNS(NS, 'g'));
  const trazo = grupo.appendChild(poner(document.createElementNS(NS, 'path'), { pathLength: 1, 'stroke-dasharray': 1, d: 'M4 21 L9 15 C7 9 12 3 17 3.5 C21 4 20 9 18 11 C20 11 19 15 14 16 L9 15 L16 8' }));
  repetir(trazo, [{ strokeDashoffset: 1, easing: 'ease-in-out' }, { strokeDashoffset: 0, offset: 0.18 }, { strokeDashoffset: 0 }], { duration: 3000 });
  repetir(grupo, [{ transform: 'rotate(-3deg)' }, { transform: 'rotate(3deg)' }], { duration: 1500, direction: 'alternate', easing: 'ease-in-out' });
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
    const pasos = cuadros(camino, k, largo);
    punto.style.transform = pasos[0].transform;
    repetir(punto, pasos, { duration });
  }
  return caja;
}

// ---------- El Claude chiquito con la computadora ----------

const C = 'cuerpo'; const S = 'sombra'; const O = 'ojo'; const G = 'compu';
// Cada pieza: color, x, y, ancho, alto. El piso está en 19.5 y el cuerpo mirando al frente va de 4 a 24.
const frente = (alto = 0) => [[C, 4, alto, 20, 15.5 - alto], [C, 4, 15, 3, 4.5], [C, 9.5, 15, 2.5, 4.5], [C, 16, 15, 2.5, 4.5], [C, 21, 15, 3, 4.5]];
const ojos = (y, alto = 2.6) => [[O, 7, y, 2.4, alto], [O, 18.8, y, 2.4, alto]];
const brazos = (izquierdo, derecho = izquierdo) => [[C, 0, izquierdo, 5, 5], [C, 23, derecho, 5, 5]];
const costado = (alto) => [[C, 2, alto, 14.5, 16.5 - alto], [S, 16, alto, 6, 16.5 - alto], [C, 3, 16, 2.5, 3.5], [C, 8, 16, 2.5, 3.5], [C, 15, 16, 2.5, 3.5], [S, 19.5, 16, 2.5, 3.5]];
const apoyada = [[G, -5.5, 18, 7, 1.5], [G, -7.2, 16.3, 2, 2], [G, -8.6, 14.8, 2, 2], [G, -10, 13.2, 2, 2], [G, -11.4, 11.6, 2, 2]];
const pasando = [[C, 1, 9, 4, 4.5], [C, 23, 4, 5, 5]];
const teclear = (arriba) => [...costado(3), [O, 2, 6.8, 3, 2.3], [O, 11, 6, 2.8, 3], ...apoyada,
  ...(arriba ? [[C, -2, 9, 6, 7.5], [S, 0, 10, 3.5, 1.2]] : [[C, -1, 9, 5, 4.5], [S, -0.5, 13, 4, 1.8], [C, -3, 14.8, 6, 3.2]])];

const POSES = {
  frente: [...frente(), ...ojos(3), ...brazos(5)],
  guino: [...frente(1), [O, 7, 6.6, 2.4, 2.4], [O, 17, 7.8, 4, 1.1], ...pasando],
  saca: [...frente(), ...ojos(3), [C, 0.5, 3, 4, 7], [C, 23, 6, 5, 5], [G, -5, -1, 5, 3.5], [G, -2, -3, 5, 2]],
  arriba: [...frente(), ...ojos(3), [C, 0, 0, 5, 5], [C, 23, 6, 5, 5], [G, -4, -8, 2, 7], [G, -4, -1.6, 8, 1.8]],
  baja: [...frente(), ...ojos(4, 2.2), [C, 0, 9, 5, 6], [C, 23, 5, 5, 5], [G, -11, 4, 4, 4], [G, -8.5, 6.5, 3.5, 3.8], [G, -6, 9.2, 8, 1.8]],
  apoya: [...frente(), ...ojos(4, 2.2), [C, 0, 11, 5, 5], [C, 23, 6, 5, 5], ...apoyada],
  lista: [...frente(), ...ojos(4, 2.2), [C, 0, 5, 5, 5], [C, 23, 4, 5, 5], [G, -5.5, 18, 7, 1.5], [G, -8, 16.8, 3, 1.4], [G, -10.3, 15.5, 3, 1.4], [G, -12.3, 14.2, 2.6, 1.4]],
  salta: [[C, 3, -1, 16, 15.5], [S, 19, -1, 3, 15.5], [C, 3, 14, 3, 5.5], [C, 8, 14, 2.5, 5.5], [C, 15, 14, 2.5, 5.5], [S, 19, 14, 3, 5.5], [O, 4, 4, 3, 2], [O, 16, 4, 2.8, 2], [C, 1, -4, 5, 7], [C, 14, -4, 5, 4], ...apoyada],
  costado: [...costado(2), [O, 2, 5, 3, 4], [O, 11, 5, 2.8, 4], [S, -2.5, 4, 4.8, 8.5], [C, -3, 12.5, 6, 5.5], ...apoyada],
  tecla1: teclear(false),
  tecla2: teclear(true),
  cierra: [...frente(1), [O, 4, 4, 2.8, 1.8], [O, 16, 4, 2.4, 1.8], [S, 18.5, 6, 1, 7], [C, 19, 6, 7, 6], [C, -2, 7.5, 7, 4.5], [G, -5, 9.5, 2.5, 3.5], [G, -3, 7.5, 2.5, 2.5], [G, -1, 5.8, 2.5, 2], [G, -5, 12.2, 9, 1.8]],
  guarda: [...frente(1), ...ojos(6.6, 2.4), ...pasando],
};

const CUADRO = 83;
const TECLEO = ['tecla1', 'tecla2', 'tecla1', 'tecla2', 'tecla2', 'tecla1', 'tecla2', 'tecla1', 'tecla1', 'tecla2', 'tecla1', 'tecla2', 'tecla2', 'tecla1', 'tecla2', 'tecla1', 'tecla2'];
const ACTO = ['guino', 'guino', 'guino', 'guino', 'saca', 'arriba', 'arriba', 'baja', 'apoya', 'lista', 'salta', 'costado', ...TECLEO, 'costado', 'cierra', 'guarda', 'guarda', 'frente'];

const dibujar = (piezas) => Object.entries(Object.groupBy(piezas, ([color]) => color)).map(([color, lista]) =>
  poner(document.createElementNS(NS, 'path'), { class: `mini-${color}`, d: lista.map(([, x, y, ancho, alto]) => `M${x} ${y}h${ancho}v${alto}h${-ancho}z`).join('') }));

// Saca la computadora un rato después de aparecer y vuelve a hacerlo cada tanto.
// `aLaVista` dice si se está viendo: si no, ni se mueve.
export function miniClaude({ primera = 1300, cada = 14_000, aLaVista = () => true } = {}) {
  const svg = poner(document.createElementNS(NS, 'svg'), { class: 'mini-claude', viewBox: '-13 -9 42 28.5', 'aria-hidden': 'true' });
  let reloj = null;
  const pose = (nombre) => { svg.dataset.pose = nombre; svg.replaceChildren(...dibujar(POSES[nombre])); };
  const actuar = (i = 0) => {
    if (i === 0 && (document.hidden || quieto() || !aLaVista())) { reloj = setTimeout(actuar, 1500); return; }
    pose(ACTO[i]);
    reloj = i + 1 < ACTO.length ? setTimeout(actuar, CUADRO, i + 1) : setTimeout(actuar, cada);
  };
  const empezar = () => { clearTimeout(reloj); pose('frente'); reloj = setTimeout(actuar, primera); };
  empezar();
  return { elemento: svg, empezar };
}
