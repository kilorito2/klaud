// El Claude chiquito del inicio de Code: sus poses, lo que hace y la ropa que se le pone en Apariencia.
import { alFrente } from './foco.js';

const NS = 'http://www.w3.org/2000/svg';
const sistemaQuieto = matchMedia('(prefers-reduced-motion: reduce)');
const quieto = () => sistemaQuieto.matches || document.body.classList.contains('movimiento-reducido');

const C = 'cuerpo'; const S = 'sombra'; const O = 'ojo'; const G = 'compu';
// Cada pieza: color, x, y, ancho, alto. El piso está en 19.5 y el cuerpo mirando al frente va de 4 a 24.
const frente = (alto = 0) => [[C, 4, alto, 20, 15.5 - alto], [C, 4, 15, 3, 4.5], [C, 9.5, 15, 2.5, 4.5], [C, 16, 15, 2.5, 4.5], [C, 21, 15, 3, 4.5]];
const ojos = (y, alto = 2.6) => [[O, 7, y, 2.4, alto], [O, 18.8, y, 2.4, alto]];
const cerrados = (y) => [[O, 6.6, y, 3.2, 1.1], [O, 18.4, y, 3.2, 1.1]];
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
  // Interacciones
  saluda1: [...frente(), ...ojos(3), [C, 0, 6, 5, 5], [C, 23, 0, 5, 5]],
  saluda2: [...frente(), ...ojos(3), [C, 0, 6, 5, 5], [C, 22.5, -3.5, 4.5, 7]],
  contento: [...frente(), ...cerrados(4), ...brazos(5)],
  festeja: [...frente(), ...cerrados(4), [C, 0, -2, 5, 7], [C, 23, -2, 5, 7]],
  agacha: [...frente(3), ...ojos(6.5, 2.2), ...brazos(9)],
  baila1: [...frente(), ...cerrados(4), [C, 0, 0, 5, 5], [C, 23, 9, 5, 5]],
  baila2: [...frente(), ...cerrados(4), [C, 0, 9, 5, 5], [C, 23, 0, 5, 5]],
  izquierda: [...frente(), [O, 5.2, 3, 2.4, 2.6], [O, 17, 3, 2.4, 2.6], ...brazos(5)],
  derecha: [...frente(), [O, 8.6, 3, 2.4, 2.6], [O, 20.4, 3, 2.4, 2.6], ...brazos(5)],
  pestanea: [...frente(), ...cerrados(4), ...brazos(5)],
  duerme: [...frente(3), ...cerrados(8), ...brazos(10.5)],
  guarda: [...frente(1), ...ojos(6.6, 2.4), ...pasando],
};

// Dónde está el cuerpo en cada pose: borde izquierdo, altura de la cabeza, ancho y dónde empiezan las patas.
const LUGAR = { guino: [4, 1, 20], guarda: [4, 1, 20], cierra: [4, 1, 20], salta: [3, -1, 19, 14], costado: [2, 2, 20, 16], tecla1: [2, 3, 20, 16], tecla2: [2, 3, 20, 16], agacha: [4, 3, 20], duerme: [4, 3, 20] };

// ---------- Ropero ----------

const LETRA_Z = (x, y, n) => [['#a9b4c8', x, y, n * 3, n], ['#a9b4c8', x + n, y + n, n, n], ['#a9b4c8', x, y + n * 2, n * 3, n]];
const CORAZON = (x, y) => [['#e8505b', x, y, 2, 2], ['#e8505b', x + 3, y, 2, 2], ['#e8505b', x - 1, y + 1, 7, 2], ['#e8505b', x, y + 3, 5, 1], ['#e8505b', x + 1, y + 4, 3, 1], ['#e8505b', x + 2, y + 5, 1, 1]];

// Cada prenda recibe el lugar del cuerpo y devuelve rectángulos [color, x, y, ancho, alto], de atrás para adelante.
const GORROS = {
  lana: ['Gorro de lana', (x, y, w, c) => [[c, x + 1.5, y - 4.5, w - 3, 4], [c, x + 3.5, y - 6, w - 7, 2], ['#f4f1ea', x - 0.5, y - 1.5, w + 1, 2.7], ['#f4f1ea', x + w / 2 - 1.7, y - 8.6, 3.4, 3]]],
  gorra: ['Gorra', (x, y, w, c) => [[c, x + 1, y - 3.6, w - 2, 4.4], [c, x + 3.5, y - 5, w - 7, 2], ['#00000040', x - 4.5, y - 0.2, 10, 1.6], [c, x - 4.5, y - 1, 10, 1.4], ['#f4f1ea', x + w / 2 - 1.5, y - 3.4, 3, 2]]],
  copa: ['Galera', (x, y, w) => [['#2b2b33', x + 4, y - 8.5, w - 8, 8], ['#4a4a56', x + 4, y - 8.5, 1.5, 8], ['#b8323a', x + 4, y - 2.8, w - 8, 1.8], ['#2b2b33', x, y - 1, w, 1.6]]],
  vaquero: ['Sombrero vaquero', (x, y, w) => [['#8a5a33', x + 4, y - 5.5, w - 8, 5], ['#8a5a33', x + 5, y - 6.7, 3.5, 2], ['#8a5a33', x + w - 8.5, y - 6.7, 3.5, 2], ['#4f311a', x + 4, y - 2.2, w - 8, 1.4], ['#a06c40', x - 4, y - 0.9, w + 8, 1.7], ['#a06c40', x - 5, y - 2.2, 2.5, 2], ['#a06c40', x + w + 2.5, y - 2.2, 2.5, 2]]],
  fiesta: ['Gorro de fiesta', (x, y, w, c) => [0, 1, 2, 3].map((n) => [n % 2 ? '#ffe08a' : c, x + 4.5 + n * 1.5, y - 1.6 - n * 2, w - 9 - n * 3, 2.1]).concat([['#f4f1ea', x + w / 2 - 1.3, y - 10, 2.6, 2.6]])],
  corona: ['Corona', (x, y, w) => [['#f2c230', x + 3, y - 2.6, w - 6, 3], ...[0, 1, 2].map((n) => ['#f2c230', x + 3 + n * ((w - 9) / 2), y - 5.6, 3, 3.2]), ['#d8434e', x + w / 2 - 1, y - 2, 2, 1.6], ['#4a8be0', x + 4.3, y - 2, 1.6, 1.6], ['#4a8be0', x + w - 5.9, y - 2, 1.6, 1.6]]],
  navidad: ['Gorro navideño', (x, y, w) => [['#cf2e3a', x + 1.5, y - 4, w - 3, 3.5], ['#cf2e3a', x + 5, y - 6.4, w - 7, 2.8], ['#cf2e3a', x + w - 4, y - 5, 5, 3], ['#f6f4ef', x + w - 0.5, y - 3, 3, 3], ['#f6f4ef', x - 0.5, y - 1.4, w + 1, 2.5]]],
  mago: ['Sombrero de mago', (x, y, w) => [['#4b3b9b', x + 3.5, y - 3.5, w - 7, 3.2], ['#4b3b9b', x + 5.5, y - 6, w - 11, 2.8], ['#4b3b9b', x + 8, y - 8.5, w - 15, 2.8], ['#3a2d7c', x - 2, y - 0.9, w + 4, 1.7], ['#ffe08a', x + 6, y - 3, 1.5, 1.5], ['#ffe08a', x + w - 7.5, y - 5, 1.5, 1.5]]],
  chef: ['Gorro de cocina', (x, y, w) => [['#f6f4ef', x + 2.5, y - 4, w - 5, 4.5], ['#f6f4ef', x + 0.5, y - 8, w - 1, 4.6], ['#d9d5cb', x + 2.5, y - 1, w - 5, 1.2], ['#d9d5cb', x + 6, y - 6.5, 1, 2.5], ['#d9d5cb', x + w - 7, y - 6.5, 1, 2.5]]],
  pirata: ['Sombrero pirata', (x, y, w) => [['#1d1d24', x - 2, y - 2.6, w + 4, 3], ['#1d1d24', x + 1.5, y - 5, w - 3, 3], ['#1d1d24', x + 5, y - 7, w - 10, 2.5], ['#d9b64a', x - 2, y - 0.3, w + 4, 0.8], ['#f4f1ea', x + w / 2 - 1.8, y - 5.2, 3.6, 2.4], ['#1d1d24', x + w / 2 - 1.1, y - 4.5, 0.8, 0.8], ['#1d1d24', x + w / 2 + 0.3, y - 4.5, 0.8, 0.8]]],
  vikingo: ['Casco vikingo', (x, y, w) => [['#8d96a3', x + 1, y - 4, w - 2, 4.6], ['#8d96a3', x + 4, y - 5.5, w - 8, 2], ['#c9a04a', x + 0.5, y - 0.6, w - 1, 1.4], ['#f0e8d4', x - 2.5, y - 4, 4, 2], ['#f0e8d4', x - 3.5, y - 7.5, 2, 4.5], ['#f0e8d4', x + w - 1.5, y - 4, 4, 2], ['#f0e8d4', x + w + 1.5, y - 7.5, 2, 4.5]]],
  boina: ['Boina', (x, y, w, c) => [[c, x - 1.5, y - 2.8, w - 1, 3.2], [c, x + 1, y - 4.4, w - 6, 2], [c, x + 7, y - 5.6, 1.4, 1.6]]],
  graduado: ['Birrete', (x, y, w) => [['#23232c', x + 3, y - 2.4, w - 6, 3], ['#33333f', x - 2, y - 4, w + 4, 1.8], ['#f2c230', x + w - 0.5, y - 3.4, 1, 5], ['#f2c230', x + w - 1.1, y + 1.2, 2.2, 1.6]]],
  auriculares: ['Auriculares', (x, y, w, c) => [['#7f8796', x - 0.5, y - 1.8, w + 1, 1.5], ['#7f8796', x - 1.3, y - 1, 1.5, 4], ['#7f8796', x + w - 0.2, y - 1, 1.5, 4], [c, x - 2.3, y + 1.8, 2.8, 4.6], [c, x + w - 0.5, y + 1.8, 2.8, 4.6]]],
  gato: ['Orejas de gato', (x, y, w, c) => [[c, x + 0.5, y - 3.2, 5, 3.6], [c, x + 1.5, y - 5, 2.6, 2], ['#f5a3b8', x + 2, y - 2.4, 2, 2], [c, x + w - 5.5, y - 3.2, 5, 3.6], [c, x + w - 4.1, y - 5, 2.6, 2], ['#f5a3b8', x + w - 4, y - 2.4, 2, 2]]],
  conejo: ['Orejas de conejo', (x, y, w) => [['#f4f1ea', x + 3, y - 9, 3.6, 9.4], ['#f4f1ea', x + w - 6.6, y - 9, 3.6, 9.4], ['#f5b8c6', x + 4.1, y - 7.5, 1.4, 6.5], ['#f5b8c6', x + w - 5.5, y - 7.5, 1.4, 6.5]]],
  diablo: ['Cuernitos', (x, y, w) => [['#b3202c', x + 1, y - 2.4, 3.6, 2.8], ['#b3202c', x + 0.5, y - 4.8, 2, 2.8], ['#b3202c', x + w - 4.6, y - 2.4, 3.6, 2.8], ['#b3202c', x + w - 2.5, y - 4.8, 2, 2.8]]],
  aureola: ['Aureola', (x, y, w) => [['#ffe27a', x + 4, y - 6, w - 8, 1.1], ['#ffe27a', x + 4, y - 3.6, w - 8, 1.1], ['#ffe27a', x + 2.9, y - 5.1, 1.2, 1.6], ['#ffe27a', x + w - 4.1, y - 5.1, 1.2, 1.6]]],
  flor: ['Flor', (x, y, w, c) => [[c, x + w - 7.5, y - 3.4, 6.4, 2.2], [c, x + w - 5.4, y - 5.5, 2.2, 6.4], ['#ffe08a', x + w - 5.4, y - 3.4, 2.2, 2.2]]],
  cresta: ['Cresta punk', (x, y, w, c) => [0, 1, 2, 3, 4].map((n) => [c, x + 4 + n * 2.5, y - [3.5, 5.5, 6.8, 5.5, 3.5][n], 2.5, [3.5, 5.5, 6.8, 5.5, 3.5][n] + 0.4])],
  planta: ['Brote', (x, y, w) => [['#4f9a4a', x + w / 2 - 0.6, y - 4, 1.2, 4.2], ['#6fbf5f', x + w / 2 - 5, y - 6.2, 4.6, 2.4], ['#6fbf5f', x + w / 2 + 0.4, y - 6.8, 4.6, 2.4]]],
};
// Los anteojos se acomodan sobre los ojos de cada pose: reciben el centro de cada uno.
const marco = (color, x, y) => [[color, x - 2.6, y - 2.4, 5.2, 0.9], [color, x - 2.6, y + 1.5, 5.2, 0.9], [color, x - 2.6, y - 2.4, 0.9, 4.8], [color, x + 1.7, y - 2.4, 0.9, 4.8]];
const ANTEOJOS = {
  sol: ['Anteojos de sol', (a, b, y) => [['#111114', a - 3, y - 1.9, b - a + 6, 1.3], ['#111114', a - 2.8, y - 1.5, 5.4, 3.6], ['#111114', b - 2.6, y - 1.5, 5.4, 3.6], ['#8fa3c0', a - 2, y - 0.9, 1.5, 0.9], ['#8fa3c0', b - 1.8, y - 0.9, 1.5, 0.9]]],
  lectura: ['Anteojos de lectura', (a, b, y) => [...marco('#2a2420', a, y), ...marco('#2a2420', b, y), ['#2a2420', a + 2.6, y - 0.8, b - a - 5.2, 0.9]]],
  redondos: ['Anteojos redondos', (a, b, y) => [...marco('#d9b64a', a, y), ...marco('#d9b64a', b, y), ['#d9b64a', a + 2.6, y - 0.8, b - a - 5.2, 0.9]]],
  tresd: ['Anteojos 3D', (a, b, y) => [['#f4f1ea', a - 3.2, y - 2.3, b - a + 6.4, 4.6], ['#e0434f', a - 2.2, y - 1.4, 4.4, 2.8], ['#3f8be0', b - 2.2, y - 1.4, 4.4, 2.8]]],
  corazones: ['Anteojos de corazón', (a, b, y) => [a, b].flatMap((c) => [['#e8508a', c - 2.8, y - 2.2, 2.4, 2], ['#e8508a', c + 0.4, y - 2.2, 2.4, 2], ['#e8508a', c - 2.8, y - 1, 5.6, 1.8], ['#e8508a', c - 1.6, y + 0.7, 3.2, 1.3]]).concat([['#e8508a', a + 2.5, y - 0.9, b - a - 5, 0.8]])],
  monoculo: ['Monóculo', (a, b, y) => [...marco('#d9b64a', b, y), ['#d9b64a', b + 2, y + 2.4, 0.7, 5]]],
  ninja: ['Vincha ninja', (a, b, y) => [['#2f3b66', a - 3, y - 4, b - a + 6, 1.8], ['#aab2c0', (a + b) / 2 - 2.6, y - 4.2, 5.2, 2.2]]],
  parche: ['Parche pirata', (a, b, y) => [['#15151a', a - 3, y - 2.6, b - a + 7, 0.9], ['#15151a', b - 2.3, y - 2, 4.8, 4.4]]],
};
const PELO = '#5a3a24';
// Va debajo de los ojos: recibe el medio de la cara y la altura de los ojos.
const CARAS = {
  bigote: ['Bigote', (m, y) => [[PELO, m - 4, y + 2, 3.6, 1.6], [PELO, m + 0.4, y + 2, 3.6, 1.6], [PELO, m - 5, y + 1.2, 1.5, 1.4], [PELO, m + 3.5, y + 1.2, 1.5, 1.4]]],
  barba: ['Barba', (m, y) => [[PELO, m - 6, y + 2, 12, 2.4], [PELO, m - 5, y + 4.3, 10, 2], [PELO, m - 3, y + 6.2, 6, 1.4], ['#3a2114', m - 1.5, y + 2.9, 3, 0.9]]],
  cachetes: ['Cachetes rosados', (m, y) => [['#f58a8a', m - 7.6, y + 2, 2.8, 1.6], ['#f58a8a', m + 4.8, y + 2, 2.8, 1.6]]],
  sonrisa: ['Sonrisa', (m, y) => [['#1c1210', m - 2.6, y + 1.6, 0.9, 0.9], ['#1c1210', m + 1.7, y + 1.6, 0.9, 0.9], ['#1c1210', m - 1.8, y + 2.4, 3.6, 0.9]]],
  nariz: ['Nariz de payaso', (m, y) => [['#e0343f', m - 1.4, y + 0.6, 2.8, 2.6], ['#ff8a90', m - 0.8, y + 1, 0.8, 0.8]]],
  barbijo: ['Barbijo', (m, y) => [['#a9d3e6', m - 5.5, y + 1.9, 11, 4], ['#87b6cb', m - 5.5, y + 3.2, 11, 0.6], ['#87b6cb', m - 5.5, y + 4.5, 11, 0.6]]],
};
// En la mano derecha: reciben la punta del brazo.
const MANOS = {
  cafe: ['Café', (x, y) => [['#f4f1ea', x - 2, y - 1, 4.4, 4.6], ['#f4f1ea', x + 2.4, y, 1.5, 2.4], ['#6b4226', x - 1.4, y - 1, 3.2, 1], ['#ffffff70', x - 0.6, y - 4, 0.8, 2], ['#ffffff70', x + 1, y - 5, 0.8, 2.4]]],
  globo: ['Globo', (x, y, c) => [['#d8d4ca', x, y - 7, 0.5, 9], [c, x - 2.6, y - 14, 5.6, 6], [c, x - 1.6, y - 15, 3.6, 8], ['#ffffff80', x - 1.4, y - 13, 1.2, 1.6]]],
  espada: ['Espada', (x, y) => [['#cfd6e0', x - 0.2, y - 9, 1.8, 9], ['#ffffff', x - 0.2, y - 9, 0.6, 9], ['#8a5a33', x - 2, y - 0.6, 5.4, 1.3], ['#6b4226', x, y + 0.5, 1.4, 3]]],
  varita: ['Varita mágica', (x, y) => [['#3a2d2a', x, y - 5, 1.1, 8], ['#ffe27a', x - 1.6, y - 7, 4.4, 1.5], ['#ffe27a', x - 0.2, y - 8.5, 1.5, 4.5]]],
  ramo: ['Flores', (x, y) => [['#4f9a4a', x, y - 2, 1.2, 5.5], ['#f58ab0', x - 2.4, y - 5, 2.6, 2.6], ['#ffe08a', x + 0.8, y - 5.4, 2.6, 2.6], ['#8ec5ff', x - 0.8, y - 7.2, 2.6, 2.6]]],
  bandera: ['Bandera', (x, y, c) => [['#8a5a33', x, y - 11, 0.9, 14], [c, x + 0.9, y - 11, 7, 4.6], ['#ffffff50', x + 0.9, y - 9.5, 7, 1.5]]],
  guitarra: ['Guitarra', (x, y) => [['#b5672f', x - 3, y + 1, 5, 4.5], ['#b5672f', x - 1, y - 1, 4, 3.5], ['#4a2b17', x - 1.5, y + 2, 1.6, 1.6], ['#5f3a20', x + 1.5, y - 6.5, 1.3, 7], ['#3a2114', x + 1, y - 8, 2.3, 1.8]]],
  pizza: ['Pizza', (x, y) => [['#c98a3f', x - 2, y - 3.6, 6.4, 1.3], ['#f2c84b', x - 1.4, y - 2.4, 5.2, 1.6], ['#f2c84b', x - 0.4, y - 0.9, 3.2, 1.6], ['#f2c84b', x + 0.6, y + 0.6, 1.3, 1.3], ['#c9372c', x, y - 2.1, 1.2, 1.2], ['#c9372c', x + 2, y - 1.6, 1.2, 1.2]]],
  mate: ['Mate', (x, y) => [['#7a4a28', x - 1.8, y - 1, 4.4, 4.4], ['#5d9a48', x - 1.3, y - 1.4, 3.4, 1], ['#c9ced6', x + 0.9, y - 5, 0.8, 4.2], ['#c9ced6', x + 0.9, y - 5, 2.2, 0.8]]],
};
const ZAPATOS = {
  zapatillas: ['Zapatillas', (x, w, c) => [[c, x - 0.6, 17.3, w + 0.8, 1.6], ['#f4f1ea', x - 0.9, 18.7, w + 1.3, 0.8]]],
  botas: ['Botas', (x, w) => [['#5f3a20', x - 0.3, 16.2, w + 0.6, 3.3], ['#3a2114', x - 0.8, 18.7, w + 1.2, 0.8]]],
  medias: ['Medias', (x, w, c) => [[c, x - 0.1, 16.4, w + 0.2, 3.1], ['#f4f1ea', x - 0.1, 17.3, w + 0.2, 0.8]]],
  patines: ['Patines', (x, w) => [['#f4f1ea', x - 0.3, 16.4, w + 0.6, 2.1], ['#e8508a', x - 0.5, 18.5, 1.2, 1], ['#e8508a', x + w - 0.7, 18.5, 1.2, 1]]],
};
// Detrás del cuerpo.
const ESPALDAS = {
  alas: ['Alas de ángel', (x, y, w) => [[x - 7, -1], [x + w + 1, 1]].flatMap(([ax, lado]) => [['#f6f4ef', ax, y + 2, 6, 3], ['#f6f4ef', ax + (lado > 0 ? 0 : 1.5), y + 5, 4.5, 2.5], ['#dcd8ce', ax + (lado > 0 ? 0 : 3), y + 7.3, 3, 2]])],
  murcielago: ['Alas de murciélago', (x, y, w) => [[x - 8, -1], [x + w, 1]].flatMap(([ax, lado]) => [['#3b2d52', ax, y + 1.5, 8, 3], ['#3b2d52', ax + (lado > 0 ? 0 : 1), y + 4.4, 2, 2.5], ['#3b2d52', ax + 3.2, y + 4.4, 1.8, 3.4], ['#3b2d52', ax + (lado > 0 ? 5 : 6), y + 4.4, 2, 2.5]])],
  mochila: ['Mochila', (x, y, w, c) => [[c, x + w - 1, y + 6, 5, 8.5], ['#00000035', x + w + 0.5, y + 10, 3.5, 3]]],
  cohete: ['Mochila cohete', (x, y, w) => [['#9aa3b0', x - 3, y + 5, 3.6, 8], ['#9aa3b0', x + w - 0.6, y + 5, 3.6, 8], ['#c0353f', x - 2.4, y + 3.4, 2.4, 1.8], ['#c0353f', x + w, y + 3.4, 2.4, 1.8], ['#ffb03a', x - 2.6, y + 13, 2.8, 2.4], ['#ffb03a', x + w - 0.2, y + 13, 2.8, 2.4]]],
  caparazon: ['Caparazón', (x, y, w) => [['#4f8a45', x - 2, y + 3, w + 4, 12], ['#3b6a34', x - 3, y + 6, w + 6, 7], ['#d9c98a', x - 3, y + 13, w + 6, 1.4]]],
};
// Al lado, apoyados en el piso.
const AMIGOS = {
  pollito: ['Pollito', () => [['#ffd84d', 32, 14, 5, 5], ['#ffd84d', 33, 12, 4, 3], ['#1c1210', 34, 13, 0.9, 0.9], ['#f08a2c', 31.6, 13.8, 1.6, 1], ['#f08a2c', 33, 18.8, 1, 0.8], ['#f08a2c', 35.4, 18.8, 1, 0.8]]],
  gatito: ['Gatito', () => [['#8b8f99', 31, 14, 7, 4.2], ['#8b8f99', 30, 11.5, 5, 4.4], ['#8b8f99', 30, 10.3, 1.3, 1.5], ['#8b8f99', 33.7, 10.3, 1.3, 1.5], ['#8b8f99', 37.6, 11.5, 1.2, 4], ['#1c1210', 31, 13, 0.8, 1], ['#1c1210', 33.2, 13, 0.8, 1], ['#8b8f99', 31.4, 18, 1.2, 1.5], ['#8b8f99', 36.4, 18, 1.2, 1.5]]],
  perrito: ['Perrito', () => [['#b98352', 31, 14, 7, 4], ['#b98352', 30, 11, 5, 4.4], ['#7a5230', 29.3, 11, 1.3, 3.2], ['#7a5230', 34.4, 11, 1.3, 3.2], ['#1c1210', 31.2, 12.5, 0.8, 0.9], ['#1c1210', 33.2, 12.5, 0.8, 0.9], ['#1c1210', 32, 13.9, 1.1, 0.8], ['#b98352', 37.6, 12.4, 1, 2.4], ['#b98352', 31.4, 17.8, 1.3, 1.7], ['#b98352', 36.3, 17.8, 1.3, 1.7]]],
  fantasma: ['Fantasmita', () => [['#eef1f7', 32, 9, 5, 1.2], ['#eef1f7', 31, 10, 7, 6], ['#eef1f7', 31, 15.8, 1.6, 1.5], ['#eef1f7', 33.7, 15.8, 1.6, 1.5], ['#eef1f7', 36.4, 15.8, 1.6, 1.5], ['#1c1210', 32.6, 11.8, 1, 1.5], ['#1c1210', 35.3, 11.8, 1, 1.5]]],
  limo: ['Limo', () => [['#63bf5a', 31, 13, 7, 6.5], ['#a6e59a', 32, 14, 1.4, 1.4], ['#1f4a1b', 32.6, 15.4, 1, 1.2], ['#1f4a1b', 35.5, 15.4, 1, 1.2], ['#1f4a1b', 33.9, 17.3, 1.2, 0.7]]],
  robot: ['Robotito', () => [['#aab2c0', 31, 11, 7, 5], ['#aab2c0', 32, 16.3, 5, 2.2], ['#5fd0ff', 32.3, 12.7, 1.4, 1.4], ['#5fd0ff', 35.3, 12.7, 1.4, 1.4], ['#7a8290', 34.1, 9.4, 0.8, 1.7], ['#e0434f', 33.8, 8.4, 1.4, 1.2], ['#5d6470', 31.6, 18.4, 2, 1.1], ['#5d6470', 35.4, 18.4, 2, 1.1]]],
  cactus: ['Cactus', () => [['#4f9a4a', 33.4, 9, 2.6, 7], ['#4f9a4a', 31, 11.5, 1.6, 2.6], ['#4f9a4a', 31, 13.2, 3, 1.3], ['#4f9a4a', 37, 10.5, 1.6, 2.6], ['#4f9a4a', 35.5, 12.2, 3, 1.3], ['#f58ab0', 34, 8, 1.5, 1.2], ['#b5622f', 32, 15.6, 5.4, 1.2], ['#b5622f', 32.6, 16.6, 4.2, 2.9]]],
};
const punto = (color, x, y, n = 1) => [color, x, y, n, n];
const EFECTOS = {
  brillos: ['Brillos', () => [[-4, 2], [31, -3], [-2, -6], [29, 8], [14, -12]].flatMap(([x, y]) => [['#ffe27a', x - 1, y, 3, 1], ['#ffe27a', x, y - 1, 1, 3]])],
  corazones: ['Corazones', () => [...CORAZON(-6, 0), ...CORAZON(30, -5)]],
  notas: ['Notas musicales', () => [[-6, -2], [30, -6]].flatMap(([x, y]) => [['#8ec5ff', x + 2, y, 0.9, 5], ['#8ec5ff', x, y + 4, 2.9, 1.8], ['#8ec5ff', x + 2, y, 2.6, 1]])],
  nieve: ['Nieve', () => [[-6, -4], [-2, 4], [2, -9], [9, -11], [18, -9], [26, -6], [31, 2], [30, -11], [-7, 10]].map(([x, y]) => punto('#f4f8ff', x, y, 1.3))],
  fuego: ['Fuego', () => [-1, 4, 9, 14, 19, 24].flatMap((x, n) => [['#f0702c', x, 13 - (n % 2) * 3, 4, 6.5 + (n % 2) * 3], ['#ffc04a', x + 1, 16 - (n % 2) * 2, 2, 3.5 + (n % 2) * 2]])],
};
const BUFANDAS = {
  lisa: ['Bufanda', (x, y, w, c) => [[c, x - 0.8, y + 8.4, w + 1.6, 2.6], [c, x + w - 7, y + 10.5, 3.4, 4.6], ['#00000030', x + w - 7, y + 10.9, 3.4, 0.8]]],
  rayada: ['Bufanda a rayas', (x, y, w, c) => [[c, x - 0.8, y + 8.4, w + 1.6, 2.6], ...[0, 1, 2, 3].map((n) => ['#f4f1ea', x + 1 + n * 5.3, y + 8.4, 2.2, 2.6]), [c, x + w - 7, y + 10.9, 3.4, 4.4], ['#f4f1ea', x + w - 7, y + 12.4, 3.4, 1.3]]],
  corbata: ['Corbata', (x, y, w, c) => [[c, x + w / 2 - 1.5, y + 8.2, 3, 1.5], [c, x + w / 2 - 1, y + 9.6, 2, 2.6], [c, x + w / 2 - 1.6, y + 12, 3.2, 2.4]]],
  cadena: ['Cadena de oro', (x, y, w) => [['#f2c230', x + 2, y + 8, 1.4, 1.4], ['#f2c230', x + 3.3, y + 9.2, w - 6.6, 1.2], ['#f2c230', x + w - 3.4, y + 8, 1.4, 1.4], ['#f2c230', x + w / 2 - 1.7, y + 10.2, 3.4, 3.2], ['#a87d12', x + w / 2 - 0.8, y + 11, 1.6, 1.5]]],
  panuelo: ['Pañuelo', (x, y, w, c) => [[c, x - 0.5, y + 8.2, w + 1, 1.8], [c, x + 4, y + 9.8, w - 8, 1.6], [c, x + 7, y + 11.2, w - 14, 1.6], ['#f4f1ea', x + 6, y + 10, 1, 1], ['#f4f1ea', x + w - 7, y + 10, 1, 1]]],
  medalla: ['Medalla', (x, y, w) => [['#3f6fd1', x + w / 2 - 3, y + 8, 1.5, 2.5], ['#3f6fd1', x + w / 2 + 1.5, y + 8, 1.5, 2.5], ['#3f6fd1', x + w / 2 - 2, y + 9.7, 4, 1.2], ['#f2c230', x + w / 2 - 1.8, y + 10.7, 3.6, 3.4], ['#fff0b0', x + w / 2 - 1, y + 11.4, 1, 1]]],
  mono: ['Moño', (x, y, w, c) => [[c, x + w / 2 - 4.5, y + 7.8, 3.6, 3.8], [c, x + w / 2 + 0.9, y + 7.8, 3.6, 3.8], ['#00000045', x + w / 2 - 1, y + 8.7, 2, 2]]],
};
// `atras` va detrás del cuerpo; el resto, encima.
const TRAJES = {
  etiqueta: ['Traje', (x, y, w, p) => [['#2c303c', x, y + 9, w, p - y - 8.5], ['#f4f1ea', x + w / 2 - 3, y + 9, 6, 3], ['#f4f1ea', x + w / 2 - 2, y + 11.5, 4, 2], ['#c0353f', x + w / 2 - 0.9, y + 9.2, 1.8, p - y - 10], ['#454b5c', x + 3, y + 10.5, 2.6, 0.9]]],
  capa: ['Capa de superhéroe', (x, y, w, p) => [['#f2c230', x + w / 2 - 2.5, y + 9.5, 5, 3.6], ['#c0353f', x + w / 2 - 1.1, y + 10.3, 2.2, 2], ['#c0353f', x - 0.5, y + 8, w + 1, 1.3]], (x, y, w) => [['#c0353f', x - 2.5, y + 8, w + 5, 10.3 - y], ['#96262f', x - 2.5, 17, w + 5, 1.4]]],
  rayas: ['Remera a rayas', (x, y, w, p) => [['#f4f1ea', x, y + 9, w, p - y - 8.5], ...[0, 1, 2].filter((n) => y + 10 + n * 2.4 < p).map((n) => ['#2f4f9e', x, y + 10 + n * 2.4, w, 1.2])]],
  overol: ['Overol', (x, y, w, p) => [['#3a66b0', x, p - 3, w, 3.5], ['#3a66b0', x + 5, y + 10, w - 10, p - y - 10], ['#3a66b0', x + 5, y + 8, 1.8, 2.5], ['#3a66b0', x + w - 6.8, y + 8, 1.8, 2.5], ['#f2c230', x + 5.3, y + 10, 1.2, 1.2], ['#f2c230', x + w - 6.5, y + 10, 1.2, 1.2]]],
  futbol: ['Camiseta argentina', (x, y, w, p) => [['#f4f7fb', x, y + 9, w, p - y - 8.5], ...[0, 1, 2].map((n) => ['#75bde8', x + 1.6 + n * 6.6, y + 9, 3.4, p - y - 8.5])]],
  medico: ['Guardapolvo', (x, y, w, p) => [['#f4f6f8', x, y + 9, w, p - y - 8.5], ['#a9d3e6', x + w / 2 - 2, y + 9, 4, 2.4], ['#c9ced6', x + w / 2 - 0.4, y + 11.4, 0.8, p - y - 11], ['#e0434f', x + 3.4, y + 10.8, 2.4, 0.8], ['#e0434f', x + 4.2, y + 10, 0.8, 2.4]]],
  astronauta: ['Traje espacial', (x, y, w, p) => [['#e6e9ef', x, y + 8.6, w, p - y - 8.1], ['#9aa3b0', x, y + 8.6, w, 1], ['#3f6fd1', x + 5, y + 10.6, 4, 2.6], ['#e0434f', x + 11, y + 10.6, 1.4, 1.4], ['#ffd84d', x + 13.4, y + 10.6, 1.4, 1.4]]],
  ninja: ['Traje ninja', (x, y, w, p) => [['#262a38', x, y + 8.6, w, p - y - 8.1], ['#c0353f', x, p - 2.4, w, 1.5], ['#c0353f', x + w - 5, p - 1.2, 1.8, 2.4]]],
  hawaiana: ['Camisa hawaiana', (x, y, w, p) => [['#1f9e9a', x, y + 9, w, p - y - 8.5], ...[[2, 10.2], [6.5, 12.4], [11.5, 10], [15.5, 12.2]].flatMap(([a, b]) => [['#ffb3c7', x + a, y + b, 2.6, 0.9], ['#ffb3c7', x + a + 0.9, y + b - 0.9, 0.9, 2.6]])]],
  campera: ['Campera de cuero', (x, y, w, p) => [['#f4f1ea', x + 7, y + 9, w - 14, p - y - 8.5], ['#5b3a26', x, y + 9, 7.5, p - y - 8.5], ['#5b3a26', x + w - 7.5, y + 9, 7.5, p - y - 8.5], ['#7d553a', x + 5.5, y + 9, 2, 2.5], ['#7d553a', x + w - 7.5, y + 9, 2, 2.5], ['#b9b9b9', x + 7.1, y + 11.5, 0.7, p - y - 11]]],
};
// Lo que se ve en Apariencia: clave del ajuste, título, prendas y el ajuste de su color.
export const ROPERO = [
  ['miniGorro', 'En la cabeza', GORROS, 'miniColorGorro'],
  ['miniAnteojos', 'En los ojos', ANTEOJOS],
  ['miniCara', 'En la cara', CARAS],
  ['miniBufanda', 'En el cuello', BUFANDAS, 'miniColorBufanda'],
  ['miniTraje', 'Ropa', TRAJES],
  ['miniMano', 'En la mano', MANOS, 'miniColorMano'],
  ['miniZapatos', 'En los pies', ZAPATOS, 'miniColorZapatos'],
  ['miniEspalda', 'En la espalda', ESPALDAS, 'miniColorEspalda'],
  ['miniAmigo', 'Compañero', AMIGOS],
  ['miniEfecto', 'Efectos', EFECTOS],
];
// Las prendas que se pueden teñir.
export const CON_COLOR = new Set(['lana', 'gorra', 'fiesta', 'boina', 'auriculares', 'gato', 'flor', 'cresta', 'lisa', 'rayada', 'mono', 'corbata', 'panuelo', 'globo', 'bandera', 'zapatillas', 'medias', 'mochila']);
export const SIN_ROPA = Object.fromEntries(ROPERO.map(([clave]) => [clave, 'ninguno']));
const COLOR_BASE = { miniColorGorro: '#c0353f', miniColorBufanda: '#3f7fd1', miniColorMano: '#e0434f', miniColorZapatos: '#3f7fd1', miniColorEspalda: '#2f9e6b' };
export const colorDe = (ropa, clave) => ropa[clave] ?? COLOR_BASE[clave];
export const CUERPOS = ['#d97757', '#5f9fe0', '#6fbf73', '#a884e0', '#f08ab5', '#e8c04a', '#9aa3ad', '#3d4150'];
// Conjuntos armados, para vestirlo de un toque.
export const CONJUNTOS = [
  ['Mago', { miniGorro: 'mago', miniCara: 'barba', miniMano: 'varita', miniEfecto: 'brillos' }],
  ['Pirata', { miniGorro: 'pirata', miniAnteojos: 'parche', miniMano: 'espada', miniTraje: 'rayas' }],
  ['Elegante', { miniGorro: 'copa', miniAnteojos: 'monoculo', miniCara: 'bigote', miniTraje: 'etiqueta', miniBufanda: 'mono' }],
  ['Superhéroe', { miniTraje: 'capa', miniAnteojos: 'sol', miniZapatos: 'botas' }],
  ['Rockero', { miniGorro: 'cresta', miniAnteojos: 'sol', miniTraje: 'campera', miniMano: 'guitarra', miniEfecto: 'notas' }],
  ['Invierno', { miniGorro: 'lana', miniBufanda: 'rayada', miniMano: 'cafe', miniZapatos: 'botas', miniEfecto: 'nieve' }],
  ['Hincha', { miniTraje: 'futbol', miniMano: 'mate', miniZapatos: 'zapatillas', miniBufanda: 'medalla' }],
  ['Ninja', { miniAnteojos: 'ninja', miniTraje: 'ninja', miniMano: 'espada' }],
  ['Angelito', { miniGorro: 'aureola', miniEspalda: 'alas', miniCara: 'cachetes' }],
  ['Cumpleaños', { miniGorro: 'fiesta', miniMano: 'globo', miniCara: 'sonrisa', miniAmigo: 'pollito' }],
];

// Qué piezas van en una pose con esa ropa, de atrás para adelante.
export function piezas(nombre, ropa = {}) {
  const cuerpo = POSES[nombre];
  const [x, y, w, patas = 15] = LUGAR[nombre] ?? [4, 0, 20];
  const ojosDe = cuerpo.filter(([color]) => color === O).map(([, ox, oy, ow, oh]) => [ox + ow / 2, oy + oh / 2]).sort((a, b) => a[0] - b[0]);
  const alturaOjos = (ojosDe[0][1] + ojosDe[1][1]) / 2;
  const traje = TRAJES[ropa.miniTraje];
  // Las manos y la computadora quedan por delante de la ropa.
  const delante = cuerpo.filter(([color, px, , ancho]) => color === G || (color === C && (px < x - 0.5 || px + ancho > x + w + 0.5)));
  const mano = delante.find(([color, px, , ancho]) => color === C && px + ancho > x + w + 0.5);
  const pies = cuerpo.filter(([color, , py, , alto]) => (color === C || color === S) && py >= 14 && py + alto === 19.5);
  return [
    ...(EFECTOS[ropa.miniEfecto]?.[1]() ?? []), ...(ESPALDAS[ropa.miniEspalda]?.[1](x, y, w, colorDe(ropa, 'miniColorEspalda')) ?? []),
    ...(traje?.[2]?.(x, y, w, patas) ?? []), ...cuerpo, ...(traje?.[1](x, y, w, patas) ?? []),
    ...pies.flatMap(([, px, , ancho]) => ZAPATOS[ropa.miniZapatos]?.[1](px, ancho, colorDe(ropa, 'miniColorZapatos')) ?? []),
    ...(CARAS[ropa.miniCara]?.[1]((ojosDe[0][0] + ojosDe[1][0]) / 2, alturaOjos) ?? []),
    ...(BUFANDAS[ropa.miniBufanda]?.[1](x, y, w, colorDe(ropa, 'miniColorBufanda')) ?? []), ...delante,
    ...((mano && MANOS[ropa.miniMano]?.[1](mano[1] + mano[3], mano[2] + 1, colorDe(ropa, 'miniColorMano'))) || []),
    ...(ANTEOJOS[ropa.miniAnteojos]?.[1](ojosDe[0][0], ojosDe[1][0], alturaOjos) ?? []),
    ...(GORROS[ropa.miniGorro]?.[1](x, y, w, colorDe(ropa, 'miniColorGorro')) ?? []),
  ];
}
export const amigo = (ropa) => AMIGOS[ropa.miniAmigo]?.[1]() ?? [];
const tenir = (svg, ropa) => svg.style.setProperty('--mini-cuerpo', ropa.miniColor ?? CUERPOS[0]);

const poner = (elemento, atributos) => { for (const [nombre, valor] of Object.entries(atributos)) elemento.setAttribute(nombre, valor); return elemento; };
// Las seguidas del mismo color van en un solo trazo.
function dibujar(lista) {
  const trazos = [];
  for (const [color, x, y, ancho, alto] of lista) {
    const d = `M${x} ${y}h${ancho}v${alto}h${-ancho}z`;
    if (trazos.at(-1)?.color === color) trazos.at(-1).d += d; else trazos.push({ color, d });
  }
  return trazos.map(({ color, d }) => poner(document.createElementNS(NS, 'path'), color.startsWith('#') ? { fill: color, d } : { class: `mini-${color}`, d }));
}
const lienzo = (atributos) => poner(document.createElementNS(NS, 'svg'), { 'aria-hidden': 'true', ...atributos });

// Quieto y de frente, para elegir la ropa.
export function muestraMini(ropa) {
  const svg = lienzo({ class: 'mini-muestra', viewBox: '-9 -13 48 33' });
  tenir(svg, ropa);
  svg.append(...dibujar(piezas('frente', ropa)), ...dibujar(amigo(ropa)));
  return svg;
}

// ---------- Lo que hace ----------

const veces = (n, ...pasos) => Array.from({ length: n }, () => pasos).flat();
const TECLEO = ['tecla1', 'tecla2', 'tecla1', 'tecla2', 'tecla2', 'tecla1', 'tecla2', 'tecla1', 'tecla1', 'tecla2', 'tecla1', 'tecla2', 'tecla2', 'tecla1', 'tecla2', 'tecla1', 'tecla2'];
const COMPU = ['guino', 'guino', 'guino', 'guino', 'saca', 'arriba', 'arriba', 'baja', 'apoya', 'lista', 'salta', 'costado', ...TECLEO, 'costado', 'cierra', 'guarda', 'guarda'];

const PAPELITOS = ['#ffe08a', '#8ec5ff', '#f5a3d0', '#9fe3a8', '#c4a7ff', '#ff9a8d'];
const papeles = (n) => PAPELITOS.flatMap((color, i) => [[color, -3 + i * 5.6, -12 + ((n * 2.2 + i * 5) % 22), 1.6, 1.6], [color, i * 5.6, -12 + ((n * 2.2 + i * 8 + 9) % 22), 1.3, 2]]);

// El arbusto: hojas cuadradas que primero crecen atrás y después lo van tapando, de afuera hacia la cara.
const VERDES = ['#2f6b2e', '#3f8339', '#4f9a45', '#63b054'];
const HOJAS = Array.from({ length: 16 * 12 }, (_, n) => {
  const [columna, fila] = [n % 16, Math.floor(n / 16)];
  const suerte = (v) => { const s = Math.sin(columna * 127.1 + fila * 311.7 + v * 74.7) * 43758.5453; return s - Math.floor(s); };
  const [x, y] = [-9 + columna * 2.9, -12 + fila * 2.63];
  const borde = Math.abs(x + 1.45 - 14) / 23; // los costados son más bajos que el medio
  return { x, y, color: VERDES[Math.floor(suerte(1) * 4)], esta: y > -12 + 16 * borde ** 3 + suerte(2) * 2.4, lejos: Math.hypot((x - 12.6) / 1.5, y - 4) + suerte(3) * 3 };
}).filter(({ esta }) => esta).sort((a, b) => a.color.localeCompare(b.color));
const hojas = (van) => HOJAS.filter(van).map(({ x, y, color }) => [color, x, y, 3, 2.75]);
const crecido = (n) => hojas(({ y }) => y > 19.5 - n * 6.4); // n de 0 a 5
const tapado = (n) => hojas(({ lejos }) => lejos > 20 - n * 2); // n de 0 a 10
const ATRAS = crecido(5);
const TODO = tapado(10);
const ESPIA = [...TODO, ['#f4f1ea', 7, 3, 3, 3], ['#f4f1ea', 18, 3, 3, 3], ['#1c1210', 8, 3.8, 1.6, 1.8], ['#1c1210', 19, 3.8, 1.6, 1.8]];
const ARBUSTO = [
  ...[1, 2, 3, 4, 5].map((n) => ['frente', 70, 0, 0, [], crecido(n)]),
  ['frente', 650, 0, 0, [], ATRAS], ['izquierda', 320, 0, 0, [], ATRAS], ['derecha', 320, 0, 0, [], ATRAS], ['frente', 450, 0, 0, [], ATRAS],
  ...Array.from({ length: 10 }, (_, n) => ['frente', 190, 0, 0, tapado(n + 1), ATRAS]),
  [null, 1100, 0, 0, TODO], [null, 420, 0, 0, ESPIA], [null, 130, 0, 0, TODO], [null, 420, 0, 0, ESPIA], [null, 900, 0, 0, TODO],
  ...[7, 4, 0].map((n) => ['frente', 80, 0, 0, tapado(n), ATRAS]),
  ...[4, 3, 2, 1].map((n) => ['contento', 80, 0, 0, [], crecido(n)]), ['contento', 350],
];

// Cada paso: pose (o ninguna), cuánto dura (ms), corrimiento a los costados, altura, lo que va adelante y lo que va atrás.
export const GESTOS = {
  saludar: ['Saludar', [...veces(4, ['saluda1', 130], ['saluda2', 130]), ['contento', 450]]],
  saltar: ['Saltar', veces(2, ['agacha', 120], ['festeja', 60, 0, -4], ['festeja', 70, 0, -7], ['festeja', 90, 0, -8], ['festeja', 70, 0, -6], ['festeja', 60, 0, -3], ['agacha', 110])],
  bailar: ['Bailar', veces(5, ['baila1', 150, -2], ['baila1', 110, -2, -1.5], ['baila2', 150, 2], ['baila2', 110, 2, -1.5])],
  festejar: ['Festejar', Array.from({ length: 20 }, (_, n) => [n % 4 < 2 ? 'festeja' : 'contento', 90, 0, n % 4 < 2 ? -2 : 0, papeles(n)])],
  querer: ['Tirar un corazón', Array.from({ length: 14 }, (_, n) => ['contento', 90, 0, 0, CORAZON(25 + (n % 4 < 2 ? 0 : 1), 1 - n * 0.9)])],
  mirar: ['Mirar alrededor', [['izquierda', 650], ['frente', 200], ['derecha', 650], ['frente', 250], ['pestanea', 110], ['frente', 130], ['pestanea', 110]]],
  dormir: ['Dormir', [['pestanea', 350], ['frente', 300], ['pestanea', 600], ...Array.from({ length: 12 }, (_, n) => ['duerme', 330, 0, 0, [...LETRA_Z(25, 1 - (n % 4) * 1.6, 0.8), ...(n % 4 > 1 ? LETRA_Z(29, -5 - (n % 4), 1.1) : [])]]), ['frente', 200], ['pestanea', 120]]],
  arbusto: ['Meterse en el arbusto', ARBUSTO],
  compu: ['Usar la computadora', COMPU.map((pose) => [pose, 83])],
};
const AL_TOCARLO = ['saludar', 'saltar', 'arbusto', 'querer', 'bailar', 'festejar'];
const SOLO = ['compu', 'mirar', 'compu', 'saludar', 'arbusto', 'compu', 'bailar', 'compu', 'dormir'];
const CADA = 30_000; // cuánto descansa entre una cosa y otra

// `aLaVista` dice si se está viendo: si no, ni se mueve. Con `cada` en 0 solo se mueve si lo tocan.
export function miniClaude({ ropa = {}, primera = 1300, cada = CADA, aLaVista = () => true, titulo = '' } = {}) {
  const svg = lienzo({ class: 'mascot', viewBox: '-13 -9 42 28.5' });
  const grupo = document.createElementNS(NS, 'g');
  const nombre = document.createElementNS(NS, 'title');
  const lado = document.createElementNS(NS, 'g');
  lado.setAttribute('class', 'mini-amigo');
  svg.append(nombre, lado, grupo);
  let reloj = null;
  let turno = 0;
  let tocado = 0;
  let puesto = ['frente'];
  const ritmo = () => ({ tranquilo: 1.5, rapido: 0.65 })[ropa.miniRitmo] ?? 1;
  const arreglar = () => {
    nombre.textContent = ropa.miniNombre || titulo;
    tenir(svg, ropa);
    lado.replaceChildren(...dibujar(amigo(ropa)));
  };
  arreglar();
  const mostrar = (paso) => {
    puesto = paso;
    const [pose, , dx = 0, dy = 0, alrededor = [], atras = []] = paso;
    svg.dataset.pose = pose ?? '';
    grupo.replaceChildren(...dibujar(atras), ...(pose ? dibujar(piezas(pose, ropa)) : []), ...dibujar(alrededor));
    grupo.setAttribute('transform', `translate(${dx} ${dy})`);
  };
  const descansar = () => { mostrar(['frente']); delete svg.dataset.gesto; if (cada) reloj = setTimeout(solo, cada); };
  const hacer = (gesto) => {
    clearTimeout(reloj);
    svg.dataset.gesto = gesto;
    const pasos = GESTOS[gesto][1];
    // Con «reducir movimiento» contesta con una sola pose.
    if (quieto()) { mostrar(gesto === 'compu' ? ['tecla1'] : gesto === 'arbusto' ? [null, 0, 0, 0, ESPIA] : [pasos[0][0], 0, 0, 0, pasos[0][4]]); reloj = setTimeout(descansar, 1200); return; }
    const seguir = (i) => {
      if (i === pasos.length) return descansar();
      mostrar(pasos[i]);
      reloj = setTimeout(seguir, pasos[i][1] * ritmo(), i + 1);
    };
    seguir(0);
  };
  function solo() {
    if (document.hidden || !alFrente() || quieto() || !aLaVista()) { reloj = setTimeout(solo, 1500); return; }
    hacer(SOLO[turno++ % SOLO.length]);
  }
  const empezar = () => { clearTimeout(reloj); mostrar(['frente']); delete svg.dataset.gesto; if (cada) reloj = setTimeout(solo, primera); };
  svg.addEventListener('mousedown', (evento) => evento.preventDefault()); // no le saca el cursor al cuadro de escribir
  svg.addEventListener('click', () => hacer(AL_TOCARLO[tocado++ % AL_TOCARLO.length]));
  empezar();
  return {
    elemento: svg, empezar, hacer,
    vestir(otra) { ropa = otra; arreglar(); mostrar(puesto); },
    andarSolo(si) { const nuevo = si ? CADA : 0; if (nuevo !== cada) { cada = nuevo; empezar(); } },
  };
}
