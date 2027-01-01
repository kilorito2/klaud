// Fondo de pantalla de la ventana: degradados, escenas dibujadas acá y archivos propios.
import { alCambiarFoco, alFrente } from './foco.js';
import { lloverEncima } from './lluvia.js';
import { h, toast } from './ui.js';

// id, nombre, ¿se mueve?
export const FONDOS = [
  ['bloques', 'Mundo de bloques', true], ['aurora', 'Aurora', true], ['estrellas', 'Estrellas', true], ['lluvia', 'Lluvia', true],
  ['atardecer', 'Atardecer', false], ['oceano', 'Océano', false], ['bosque', 'Bosque', false], ['noche', 'Noche violeta', false],
];
export const seMueve = (fondo = '') => FONDOS.some(([id, , movil]) => movil && id === fondo) || /\.(gif|mp4|webm)$/.test(fondo);
const urlPropia = (fondo) => `fondo://propio/${fondo.slice('propio:'.length)}`;

/* ---------- Escenas: cada una devuelve cómo pintar el segundo `t` ---------- */

// Número fijo entre 0 y 1 para cada casilla: el paisaje siempre es el mismo.
const azar = (a, b = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

function bloques(ctx, ancho, alto) {
  const lado = Math.max(4, Math.round(alto / 24));
  const pasto = ['#5fa83b', '#69b344', '#569a35'];
  const tierra = ['#7b5433', '#86603c', '#6e4a2c'];
  const piedra = ['#77797c', '#6c6e71', '#808285'];
  const altura = (x, semilla) => Math.round(4 + 2.4 * Math.sin(x * 0.23 + semilla) + 1.7 * Math.sin(x * 0.11 + semilla * 2));
  return (t) => {
    const cielo = ['#5d9ce8', '#6aa6ec', '#79b1ef', '#8bbdf2', '#9ecaf4', '#b3d6f6'];
    cielo.forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(0, Math.floor((alto * i) / 6), ancho, Math.ceil(alto / 6) + 1); });
    ctx.fillStyle = '#fff3b0';
    ctx.fillRect(Math.round(ancho * 0.78), lado * 2, lado * 3, lado * 3);
    ctx.fillStyle = '#eaf3fc';
    for (let i = 0; i < 7; i += 1) {
      const largo = lado * (4 + Math.floor(azar(i) * 5));
      const total = ancho + largo * 2;
      const x = Math.round(((azar(i, 2) * total + t * lado * 0.35) % total) - largo);
      const y = lado * (2 + Math.floor(azar(i, 3) * 6));
      ctx.fillRect(x, y, largo, lado);
      ctx.fillRect(x + lado, y - lado, largo - lado * 2, lado);
    }
    // Montañas al fondo, más lentas que el suelo.
    for (const { velocidad, semilla, base, tonos, color } of [{ velocidad: 0.12, semilla: 5, base: 5, color: '#7fa9a0' }, { velocidad: 0.4, semilla: 1, base: 0, tonos: true }]) {
      const corrido = t * velocidad;
      const primera = Math.floor(corrido);
      for (let i = 0; i <= Math.ceil(ancho / lado) + 1; i += 1) {
        const columna = primera + i;
        const x = Math.round((i - (corrido - primera)) * lado);
        const arriba = altura(columna, semilla) + base;
        for (let y = 0; y < arriba; y += 1) {
          const pisos = arriba - 1 - y;
          const grupo = pisos === 0 ? pasto : pisos < 3 ? tierra : piedra;
          ctx.fillStyle = tonos ? grupo[Math.floor(azar(columna, y) * 3)] : color;
          ctx.fillRect(x, alto - (y + 1) * lado, lado, lado);
        }
        if (tonos && azar(columna, 9) > 0.9) {
          const suelo = alto - arriba * lado;
          ctx.fillStyle = '#5b3f22';
          ctx.fillRect(x, suelo - lado * 3, lado, lado * 3);
          ctx.fillStyle = '#3f7a2a';
          ctx.fillRect(x - lado, suelo - lado * 5, lado * 3, lado * 2);
          ctx.fillRect(x, suelo - lado * 6, lado, lado);
        }
      }
    }
  };
}

function estrellas(ctx, ancho, alto) {
  const cuantas = Math.max(50, Math.round((ancho * alto) / 5000));
  const cielo = ctx.createLinearGradient(0, 0, 0, alto);
  cielo.addColorStop(0, '#05070f');
  cielo.addColorStop(1, '#151a33');
  return (t) => {
    ctx.fillStyle = cielo;
    ctx.fillRect(0, 0, ancho, alto);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < cuantas; i += 1) {
      const cerca = 0.3 + azar(i, 3) * 0.7;
      ctx.globalAlpha = cerca * (0.55 + 0.45 * Math.sin(t * (0.6 + azar(i, 4) * 1.6) + i));
      const radio = 0.5 + cerca * 1.3;
      ctx.fillRect((azar(i) * ancho + t * cerca * 5) % ancho, azar(i, 2) * alto, radio, radio);
    }
    ctx.globalAlpha = 1;
  };
}

function lluvia(ctx, ancho, alto) {
  const cuantas = Math.round(ancho / 7);
  const cielo = ctx.createLinearGradient(0, 0, 0, alto);
  cielo.addColorStop(0, '#1a222c');
  cielo.addColorStop(1, '#2c3a47');
  return (t) => {
    ctx.fillStyle = cielo;
    ctx.fillRect(0, 0, ancho, alto);
    ctx.strokeStyle = '#a9c4dc';
    for (let i = 0; i < cuantas; i += 1) {
      const cerca = 0.35 + azar(i, 3) * 0.65;
      const largo = 20 * cerca;
      const y = ((azar(i, 2) * (alto + 60) + t * 520 * cerca) % (alto + 60)) - 30;
      const x = azar(i) * (ancho + 60) - y * 0.08;
      ctx.globalAlpha = cerca * 0.45;
      ctx.lineWidth = cerca * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - largo * 0.08, y + largo);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };
}

// `escala`: cuántos píxeles de pantalla ocupa uno del dibujo. `cuadros`: por segundo.
const ESCENAS = { bloques: { crear: bloques, escala: 2, cuadros: 20 }, estrellas: { crear: estrellas, escala: 1, cuadros: 30 }, lluvia: { crear: lluvia, escala: 1, cuadros: 40 } };

const aurora = () => h('div', { class: 'fondo-aurora' }, h('i'), h('i'), h('i'));

// Cuadro quieto, para las muestras de Configuración.
export function muestraFondo(id) {
  const escena = ESCENAS[id];
  if (!escena) return h('span', { class: `fondo-muestra fondo-${id}` });
  const lienzo = h('canvas', { class: 'fondo-muestra', width: 148, height: 84 });
  escena.crear(lienzo.getContext('2d'), 148, 84)(3);
  return lienzo;
}
export const muestraPropia = ({ id, video }) => (video
  ? h('video', { class: 'fondo-muestra', src: `fondo://propio/${id}#t=0.1`, muted: true, preload: 'metadata' })
  : h('img', { class: 'fondo-muestra', src: `fondo://propio/${id}`, alt: '', loading: 'lazy' }));

/* ---------- El fondo puesto ---------- */

const caja = h('div', { id: 'fondo-pantalla', 'aria-hidden': 'true' });
let puesto = null;
let apagar = () => {};

function animar(id, quieto) {
  const { crear, escala, cuadros } = ESCENAS[id];
  const lienzo = h('canvas', { class: id === 'bloques' ? 'pixeles' : '' });
  let pintar = () => {};
  let pedido = 0;
  let ultimo = 0;
  let t = 3;
  const medir = () => {
    lienzo.width = Math.ceil(innerWidth / escala);
    lienzo.height = Math.ceil(innerHeight / escala);
    pintar = crear(lienzo.getContext('2d'), lienzo.width, lienzo.height);
    pintar(t);
  };
  const paso = (ahora) => {
    if (!alFrente()) { pedido = 0; return; }
    pedido = requestAnimationFrame(paso); // con la ventana oculta el navegador deja de llamar
    if (ahora - ultimo < 1000 / cuadros - 2) return;
    t += Math.min(0.1, (ahora - ultimo) / 1000);
    ultimo = ahora;
    pintar(t);
  };
  medir();
  addEventListener('resize', medir);
  if (!quieto) pedido = requestAnimationFrame(paso);
  const dejar = alCambiarFoco((si) => { if (si && !quieto && !pedido) pedido = requestAnimationFrame(paso); });
  const secar = id === 'lluvia' && !quieto ? lloverEncima() : () => {};
  apagar = () => { cancelAnimationFrame(pedido); removeEventListener('resize', medir); dejar(); secar(); };
  return lienzo;
}

// Un cuadro del video puesto: se muestra al instante mientras carga, que en uno pesado se nota.
const TAPA = 'rusty.fondo.tapa';
const verTapa = () => { try { return JSON.parse(localStorage.getItem(TAPA)); } catch { return null; } };
function guardarTapa(fondo, video) {
  if (!video.videoWidth || !video.isConnected) return;
  const escala = Math.min(1, 1600 / video.videoWidth);
  const lienzo = h('canvas', { width: Math.round(video.videoWidth * escala), height: Math.round(video.videoHeight * escala) });
  try {
    lienzo.getContext('2d').drawImage(video, 0, 0, lienzo.width, lienzo.height);
    localStorage.setItem(TAPA, JSON.stringify({ fondo, imagen: lienzo.toDataURL('image/webp', 0.8) }));
  } catch { /* sin lugar: se verá recién cuando cargue */ }
}

function propio(fondo, quieto) {
  const src = urlPropia(fondo);
  const falla = () => toast('No pude mostrar ese fondo. Probá con otro archivo.');
  if (/\.(mp4|webm)$/.test(fondo)) {
    const tapa = verTapa();
    const video = h('video', { crossOrigin: 'anonymous', muted: true, loop: true, playsInline: true, onerror: falla, poster: tapa?.fondo === fondo ? tapa.imagen : undefined });
    video.src = src;
    const debe = () => !document.hidden && !quieto && alFrente();
    const seguir = () => (debe() ? video.play().catch(() => {}) : video.pause());
    document.addEventListener('visibilitychange', seguir);
    const dejar = alCambiarFoco(seguir);
    video.addEventListener('loadeddata', () => { seguir(); if (tapa?.fondo !== fondo) setTimeout(guardarTapa, 400, fondo, video); }, { once: true });
    // Un video puede frenarse solo (al volver de la suspensión, o si se corta la lectura): se retoma, y si no avanza se abre de nuevo.
    let antes = -1;
    let trabado = 0;
    const guardia = setInterval(() => {
      trabado = debe() && video.currentTime === antes ? trabado + 1 : 0;
      antes = video.currentTime;
      if (trabado === 1) seguir();
      else if (trabado >= 4 && !video.error) { trabado = 0; antes = -1; video.load(); seguir(); }
    }, 1500);
    apagar = () => { clearInterval(guardia); dejar(); document.removeEventListener('visibilitychange', seguir); video.pause(); video.removeAttribute('src'); video.load(); };
    return video;
  }
  const imagen = h('img', { src, alt: '', onerror: falla });
  if (!quieto || !fondo.endsWith('.gif')) return imagen;
  // Un GIF no se puede pausar: se deja su primer cuadro dibujado.
  const lienzo = h('canvas');
  imagen.addEventListener('load', () => {
    lienzo.width = imagen.naturalWidth;
    lienzo.height = imagen.naturalHeight;
    lienzo.getContext('2d').drawImage(imagen, 0, 0);
  });
  return lienzo;
}

const menosMovimiento = matchMedia('(prefers-reduced-motion: reduce)');

export function aplicarFondo({ fondo = 'ninguno', fondoMovimiento = true, fondoVelo = 60, fondoDesenfoque = 0, fondoAjuste = 'cubrir', reducirMovimiento }) {
  const hay = fondo !== 'ninguno' && (fondo.startsWith('propio:') || FONDOS.some(([id]) => id === fondo));
  document.documentElement.classList.toggle('con-fondo', hay);
  caja.style.setProperty('--velo', `${fondoVelo}%`);
  caja.style.setProperty('--desenfoque', `${fondoDesenfoque}px`);
  const quieto = !fondoMovimiento || Boolean(reducirMovimiento) || menosMovimiento.matches;
  const mosaico = fondoAjuste === 'mosaico' && fondo.startsWith('propio:') && !/\.(mp4|webm)$/.test(fondo);
  const clave = `${hay ? fondo : ''}|${quieto}|${mosaico}`;
  caja.dataset.ajuste = fondoAjuste;
  caja.classList.toggle('borroso', fondoDesenfoque > 0);
  if (clave === puesto) return;
  puesto = clave;
  apagar();
  apagar = () => {};
  caja.className = `${fondoDesenfoque > 0 ? 'borroso' : ''}${quieto ? ' quieto' : ''}`;
  if (!hay) { caja.remove(); caja.replaceChildren(); return; }
  let dibujo;
  if (mosaico) {
    dibujo = h('div');
    dibujo.style.backgroundImage = `url("${urlPropia(fondo)}")`;
  } else if (fondo.startsWith('propio:')) dibujo = propio(fondo, quieto);
  else if (ESCENAS[fondo]) dibujo = animar(fondo, quieto);
  else dibujo = fondo === 'aurora' ? aurora() : h('div', { class: `fondo-${fondo}` });
  dibujo.classList.add('fondo-dibujo');
  caja.replaceChildren(dibujo);
  if (!caja.isConnected) document.body.prepend(caja);
}

// Mientras se arrastra un control se ve el cambio sin guardarlo todavía.
export const previaFondo = (nombre, valor) => { caja.style.setProperty(nombre, valor); if (nombre === '--desenfoque') caja.classList.toggle('borroso', valor !== '0px'); };
